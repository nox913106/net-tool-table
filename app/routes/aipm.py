"""
賈維斯 API (app/aipm.py).

  GET  /api/aipm/inbox                     my questions from 賈維斯 and the projects with suggestions waiting
  GET  /api/aipm/{card_id}                 the conversation, open items, what the system sees, the items to point at
  POST /api/aipm/{card_id}/chat            the engineer's note + screenshots (also kept as a comment) → 賈維斯's review
  POST /api/aipm/{card_id}/review          ask 賈維斯 to look at the project now
  POST /api/aipm/items/{id}/apply          採用 a suggested change          POST .../dismiss   略過
  POST /api/aipm/items/{id}/undo           復原 a change                     POST .../resolve   追蹤事項完成
  POST /api/aipm/items/{id}/answer         answer 賈維斯's question (kept as a comment; 賈維斯 reviews again)

HARD RULE: 賈維斯 changes nothing by itself. 採用 / 復原 / 略過 of a change: only the project's lead or a board
administrator with edit rights over it (aipm.can_approve), and never on an item that is complete or canceled.
Everyone sees only the messages and items about cards they can already see.
Every change uses the board's route functions with the approver's request, so the usual permissions apply too.
"""
import asyncio
import json
from typing import List, Optional

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, field_validator

from .. import ai, aipm, i18n, richtext
from ..auth import current_user
from ..database import get_db

router = APIRouter(prefix="/api/aipm", tags=["aipm"])


def _member(user: dict):
    if user.get("role") == "guest":
        raise HTTPException(status_code=403, detail="帳號尚未開通")


async def _visible_root(card_id: int, user: dict) -> dict:
    from .tasks import _get_visible, is_history
    db = await get_db()
    try:
        await _get_visible(db, card_id, user)
        try:
            root = await aipm._root(db, card_id)
        except ValueError as e:
            raise HTTPException(status_code=404, detail=str(e))
        await _get_visible(db, root["id"], user)
        root["history"] = await is_history(db, root["id"])
        return root
    finally:
        await db.close()


def _plain(v):
    return v.isoformat() if hasattr(v, "isoformat") else v


def _item(r: dict) -> dict:
    out = dict(r)
    for k in ("action", "undo", "options"):
        try:
            out[k] = json.loads(r[k]) if r.get(k) else None
        except ValueError:
            out[k] = None
    if out.get("undo"):
        out["undo"] = True                                    # the old text stays on the server
    return out


async def state(root: dict, request: Request) -> dict:
    user = request.state.user
    try:
        snap = await aipm.snapshot(request, root["id"])
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    visible = {it["card"] for it in snap["items"]} | {root["id"]}     # the cards this person can see
    db = await get_db()
    try:
        cur = await db.execute("SELECT * FROM aipm_messages WHERE card_id = ? ORDER BY id DESC LIMIT 120", (root["id"],))
        msgs = [m for m in (dict(r) for r in await cur.fetchall())
                if set(json.loads(m["cards"]) if m.get("cards") else [root["id"]]) <= visible][:60][::-1]
        cur = await db.execute("""SELECT * FROM aipm_items WHERE card_id = ? AND (status = 'pending' OR id IN
                                      (SELECT id FROM aipm_items WHERE card_id = ? AND status != 'pending' ORDER BY id DESC LIMIT 80))
                                  ORDER BY id DESC""", (root["id"], root["id"]))
        items = [_item(dict(r)) for r in await cur.fetchall() if (r["target_card"] or root["id"]) in visible]
        approve = await aipm.can_approve(db, root["id"], user)
        who_approves = await aipm.approvers(db, root["id"])
        cur = await db.execute("SELECT * FROM aipm_runs WHERE card_id = ?", (root["id"],))
        run = await cur.fetchone()
        uids = {m["user_id"] for m in msgs if m["user_id"]} | {i["assignee_id"] for i in items if i.get("assignee_id")} \
            | {i["done_by"] for i in items if i.get("done_by")}
        names = {}
        if uids:
            cur = await db.execute(f"SELECT id, username, display_name FROM users WHERE id IN ({','.join('?' * len(uids))})", list(uids))
            names = {r["id"]: r["display_name"] or r["username"] for r in await cur.fetchall()}
    finally:
        await db.close()
    for m in msgs:
        m["payload"] = json.loads(m["payload"]) if m.get("payload") else None
        m["images"] = json.loads(m["images"]) if m.get("images") else []
        m["who"] = names.get(m["user_id"]) if m["user_id"] else None
    for i in items:
        i["assignee"] = names.get(i.get("assignee_id"))
        i["done_by_name"] = names.get(i.get("done_by"))
        aipm.shown(i)
    for m in msgs:                              # the changes a reply proposed, as the server titled them
        for x in ((m["payload"] or {}).get("proposals") or []) if isinstance(m["payload"], dict) else []:
            aipm.shown(x)
    s = ai.settings()
    pool = await asyncio.to_thread(ai.usable) if s["enabled"] else []
    return {"root": {k: root[k] for k in ("id", "title", "kind", "status")}, "history": root.get("history", False),
            "enabled": aipm.enabled() and bool(pool), "me": user.get("id"),
            "vision": any(ai.sees_images(p, s) for p in pool),
            "can_approve": approve, "approvers": [a["name"] for a in who_approves],
            "patrol": s.get("aipm_patrol") or "08:30",
            "run": dict(run) if run else None, "messages": msgs, "items": items, "signals": snap["signals"],
            "targets": [{"code": it["code"], "title": it["title"], "kind": it["kind"], "card": it["card"],
                         "sub": it["id"] if it["kind"] == "sub" else None, "level": it["level"], "status": it["status"]}
                        for it in snap["items"]],
            "counts": A_counts(snap)}


def A_counts(snap) -> dict:
    from ..ai_assist import lists
    return lists(snap["items"], snap["today"])["counts"]


@router.get("/inbox")
async def inbox(request: Request):
    user = current_user(request)
    me = user.get("id")
    db = await get_db()
    try:
        cur = await db.execute("""SELECT i.id, i.card_id, i.title, i.code, i.options, i.created_at, t.title AS card_title
                                  FROM aipm_items i JOIN tasks t ON t.id = i.card_id
                                  WHERE i.kind = 'question' AND i.status = 'pending' AND i.assignee_id IS ? ORDER BY i.id DESC LIMIT 30""", (me,))
        questions = [dict(r) for r in await cur.fetchall()]
        cur = await db.execute("""SELECT i.card_id, t.title, COUNT(*) AS n FROM aipm_items i JOIN tasks t ON t.id = i.card_id
                                  WHERE i.kind = 'proposal' AND i.status = 'pending'
                                  GROUP BY i.card_id ORDER BY MAX(i.id) DESC LIMIT 200""")
        projects = []
        for r in await cur.fetchall():               # only where I am the one who approves, and can see it
            if len(projects) < 20 and await aipm.can_approve(db, r["card_id"], user) and await aipm.sees(db, me, [r["card_id"]]):
                projects.append(dict(r))
        questions = [q for q in questions if await aipm.sees(db, me, [q["card_id"]])]
    finally:
        await db.close()
    for q in questions:
        q["options"] = json.loads(q["options"]) if q.get("options") else []
    return {"enabled": aipm.enabled(), "questions": questions, "projects": projects}


@router.get("/{card_id}")
async def get_state(card_id: int, request: Request):
    user = current_user(request)
    _member(user)
    root = await _visible_root(card_id, user)
    return await state(root, request)


class ChatIn(BaseModel):
    text: str = ""
    images: List[int] = []
    card: Optional[int] = None             # the item the note is about (a card of this project)
    sub: Optional[int] = None              # … or one of its subtasks
    code: Optional[str] = None
    record: bool = True                    # also keep it as a comment on that item

    @field_validator("text")
    @classmethod
    def v_text(cls, v):
        return (v or "").strip()[:4000]


def _fail(e):
    raise HTTPException(status_code=400, detail=aipm._err(e))


@router.post("/{card_id}/chat")
async def chat(card_id: int, body: ChatIn, request: Request):
    from .tasks import CommentIn, add_comment, _comment
    user = current_user(request)
    _member(user)
    root = await _visible_root(card_id, user)
    if root["history"]:
        raise HTTPException(status_code=403, detail="歷史區的專案不能再修改")
    if not body.text and not body.images:
        raise HTTPException(status_code=400, detail="請描述一下狀況或貼上截圖")
    target = body.card or root["id"]
    tr = await _visible_root(target, user)
    if tr["id"] != root["id"]:
        raise HTTPException(status_code=400, detail="這個項目不屬於這個專案")
    if body.sub:
        db = await get_db()
        try:
            c = await _comment(db, target, body.sub)
            if not c["is_task"]:
                raise HTTPException(status_code=400, detail="只能指向子任務")
        finally:
            await db.close()
    if body.record:
        await add_comment(target, CommentIn(body=richtext.from_plain(body.text), images=body.images, parent_id=body.sub), request)
    db = await get_db()
    try:
        pics = await aipm.load_images(db, target, body.images, user)
    finally:
        await db.close()
    msg = {"text": body.text, "code": body.code, "images": len(pics), "card": target,
           "image_ids": [{"id": i, "task": target} for i in body.images]}
    try:
        res = await aipm.review(root["id"], request, "chat", msg, pics)
    except (ValueError, RuntimeError) as e:
        if body.record:                                       # the note is a comment already: sent again, it must not become another one
            raise HTTPException(status_code=400, detail={"msg": aipm._err(e), "recorded": True})
        _fail(e)
    out = await state(root, request)
    out["result"] = res
    return out


@router.post("/{card_id}/review")
async def review_now(card_id: int, request: Request):
    user = current_user(request)
    _member(user)
    root = await _visible_root(card_id, user)
    if root["history"]:
        raise HTTPException(status_code=403, detail="歷史區的專案不能再修改")
    try:
        res = await aipm.review(root["id"], request, "manual")
    except (ValueError, RuntimeError) as e:
        _fail(e)
    out = await state(root, request)
    out["result"] = res
    return out


async def _load_item(item_id: int, user: dict):
    db = await get_db()
    try:
        cur = await db.execute("SELECT * FROM aipm_items WHERE id = ?", (item_id,))
        r = await cur.fetchone()
    finally:
        await db.close()
    if not r:
        raise HTTPException(status_code=404, detail="找不到這個項目")
    root = await _visible_root(r["card_id"], user)
    if r["target_card"] and r["target_card"] != root["id"]:
        await _visible_root(r["target_card"], user)          # the item's own card too
    return dict(r), root


async def _approver(root: dict, user: dict):
    db = await get_db()
    try:
        ok = await aipm.can_approve(db, root["id"], user)
    finally:
        await db.close()
    if not ok:
        raise HTTPException(status_code=403, detail="賈維斯的變更只有專案負責人或看板管理人可以核准")


@router.post("/items/{item_id}/apply")
async def apply_item(item_id: int, request: Request):
    user = current_user(request)
    _member(user)
    it, root = await _load_item(item_id, user)
    if it["kind"] != "proposal" or it["status"] != "pending":
        raise HTTPException(status_code=400, detail="這個建議已經處理過了")
    await _approver(root, user)
    try:
        undo = await aipm.apply_action(json.loads(it["action"]), request)
    except (ValueError, HTTPException) as e:
        await aipm._set(item_id, error=aipm._err(e)[:300])
        _fail(e)
    await aipm._set(item_id, status="applied", undo=json.dumps(undo, ensure_ascii=False), done_by=user.get("id"), error=None)
    return await state(root, request)


@router.post("/items/{item_id}/undo")
async def undo_item(item_id: int, request: Request):
    user = current_user(request)
    _member(user)
    it, root = await _load_item(item_id, user)
    if it["kind"] != "proposal" or it["status"] not in ("applied", "auto") or not it.get("undo"):
        raise HTTPException(status_code=400, detail="這個變更不能復原")
    await _approver(root, user)
    try:
        await aipm.undo_action(json.loads(it["action"]), json.loads(it["undo"]), request)
    except (ValueError, HTTPException) as e:
        _fail(e)
    await aipm._set(item_id, status="undone", done_by=user.get("id"))
    return await state(root, request)


@router.post("/items/{item_id}/dismiss")
async def dismiss_item(item_id: int, request: Request):
    user = current_user(request)
    _member(user)
    it, root = await _load_item(item_id, user)
    if it["status"] != "pending":
        raise HTTPException(status_code=400, detail="這個項目已經處理過了")
    if it["kind"] == "proposal":
        await _approver(root, user)
    elif it["kind"] == "question" and it["assignee_id"] != user.get("id"):
        await _approver(root, user)
    await aipm._set(item_id, status="dismissed", done_by=user.get("id"))
    return await state(root, request)


@router.post("/items/{item_id}/resolve")
async def resolve_item(item_id: int, request: Request):
    user = current_user(request)
    _member(user)
    it, root = await _load_item(item_id, user)
    if it["kind"] != "tracking" or it["status"] != "pending":
        raise HTTPException(status_code=400, detail="這個項目已經處理過了")
    await aipm._set(item_id, status="resolved", done_by=user.get("id"))
    return await state(root, request)


class AnswerIn(BaseModel):
    text: str

    @field_validator("text")
    @classmethod
    def v_text(cls, v):
        v = (v or "").strip()[:2000]
        if not v:
            raise ValueError("請輸入回答")
        return v


async def _check_answer(it: dict, root: dict, user: dict):
    if it["kind"] != "question" or it["status"] != "pending":
        raise HTTPException(status_code=400, detail="這個問題已經回答過了")
    if it["assignee_id"] != user.get("id"):
        await _approver(root, user)


async def _record_answer(it: dict, root: dict, user: dict, answer: str, request: Request) -> str:
    """Mark one question answered (by the person asked, or an approver) and keep the answer as a comment."""
    from .tasks import CommentIn, add_comment
    await _check_answer(it, root, user)
    await aipm._set(it["id"], status="answered", answer=answer, done_by=user.get("id"))
    text = i18n.tr("回覆賈維斯的問題「{0}」：{1}", it["title"], answer)
    if not root["history"]:
        try:                                          # the comment is Markdown: the question and the typed answer shown as written
            await add_comment(it["target_card"] or root["id"],
                              CommentIn(body=richtext.from_plain(text), parent_id=it["target_sub"]), request)
        except HTTPException:
            pass
    return (f"{it['code']}：" if it.get("code") else "") + text


async def _review_answers(root: dict, request: Request, lines: List[str], code: Optional[str]):
    out_err = None
    try:
        await aipm.review(root["id"], request, "chat", {"text": "\n".join(lines), "code": code, "images": 0}, kind="answer")
    except (ValueError, RuntimeError) as e:
        out_err = aipm._err(e)
    out = await state(root, request)
    out["warning"] = out_err
    return out


@router.post("/items/{item_id}/answer")
async def answer_item(item_id: int, body: AnswerIn, request: Request):
    user = current_user(request)
    _member(user)
    it, root = await _load_item(item_id, user)
    line = await _record_answer(it, root, user, body.text, request)
    return await _review_answers(root, request, [line], it["code"])


class AnswerOne(BaseModel):
    id: int
    text: str


class AnswersIn(BaseModel):
    answers: List[AnswerOne]


@router.post("/{card_id}/answers")
async def answer_many(card_id: int, body: AnswersIn, request: Request):
    """Several of 賈維斯's questions answered at once: every answer is recorded, then 賈維斯 reviews once with
    all of them together (instead of re-planning after each one)."""
    user = current_user(request)
    _member(user)
    root = await _visible_root(card_id, user)
    picked = [(a.id, (a.text or "").strip()[:2000]) for a in body.answers[:30] if (a.text or "").strip()]
    if not picked:
        raise HTTPException(status_code=400, detail="請至少回答一個問題")
    items = []
    for item_id, text in picked:                    # check all first: either every answer is kept or none
        it, r = await _load_item(item_id, user)
        if r["id"] != root["id"]:
            raise HTTPException(status_code=400, detail="這個問題不屬於這個專案")
        await _check_answer(it, root, user)
        items.append((it, text))
    lines, codes = [], set()
    for it, text in items:
        lines.append(await _record_answer(it, root, user, text, request))
        codes.add(it["code"])
    head = i18n.tr("一次回覆了賈維斯的 {0} 個問題，請一起考慮後再調整：", len(lines)) if len(lines) > 1 else ""
    return await _review_answers(root, request, ([head] if head else []) + lines, codes.pop() if len(codes) == 1 else None)
