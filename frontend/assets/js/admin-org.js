/* =============================================================================
   IPMS — admin: 組織架構 (#org)
   Departments as a tree with their 主管, people in them, 兼任 and 代理主管.
   Everything is drag and drop and saved at once; every change answers with the
   whole chart (the 上級 of everyone is worked out again on the server, app/org.py).
   ============================================================================= */
'use strict';

(() => {
  const { el, svg, api, toast } = TT;

  function render(body, actions, { confirmDialog }) {
    let S = null;                                   // the chart: {units, members, people, today}
    let sel = null;                                 // {kind: 'unit'|'person', id}
    let drag = null;                                // {kind, id, from, as}
    let q = '';
    const collapsed = new Set(TT.store.get('org-collapsed', []));
    const saveCollapsed = () => TT.store.set('org-collapsed', [...collapsed]);

    const pById = id => S.people.find(p => p.id === id);
    const uById = id => S.units.find(u => u.id === id);
    const nameOf = id => pById(id)?.name || '—';
    const kids = pid => S.units.filter(u => (u.parent_id ?? null) === pid).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const homeOf = p => p.unit_id ?? S.units.find(u => u.head_id === p.id)?.id ?? null;
    const membersOf = (uid, role) => S.members.filter(m => m.unit_id === uid && m.role === role);
    const peopleIn = uid => S.people.filter(p => p.unit_id === uid && uById(uid)?.head_id !== p.id);

    // ------------------------------------------------------------ layout
    const search = el('input', { class: 'input org-q', type: 'search', placeholder: _t('搜尋部門或人員…'), 'aria-label': _t('搜尋部門或人員') });
    const addTop = el('button', { class: 'btn btn-primary', type: 'button', html: svg('plus') + _t('新增部門') });
    const seedBtn = el('button', { class: 'btn', type: 'button', html: svg('download') + _t('從 AD 部門建立') });
    const allOpen = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('全部展開') });
    const allShut = el('button', { class: 'btn btn-ghost', type: 'button', text: _t('全部收合') });
    actions.replaceChildren(seedBtn, addTop);
    const syncHost = el('div');
    const exceptions = el('div');
    api('/api/users').then(d => syncHost.replaceChildren(TT.dirsyncBar(d.dirsync, async () => { S = await api('/api/org'); paint(); }))).catch(() => {});
    const tree = el('div', { class: 'org-tree', role: 'tree' });
    const rootDrop = el('div', { class: 'org-root-drop', text: _t('拖到這裡：移到最上層') });
    const loose = el('div', { class: 'org-loose' });
    const detail = el('div', { class: 'org-detail' });
    const stats = el('div', { class: 'org-stats' });
    body.append(
      el('div', { class: 'org-tools' }, search, allOpen, allShut, stats),
      syncHost, exceptions,
      el('p', { class: 'hint org-how', html: _t('拖曳<b>部門</b>可以換上層或調整順序（放在部門上半＝前面、中間＝底下、下半＝後面）；拖曳<b>人員</b>到部門＝換部門，按住 <kbd>Ctrl</kbd> 再放＝<b>兼任</b>；拖到部門的<b>主管格</b>＝設為主管。每個變動立即儲存，所有人的上級會跟著重新推算。') }),
      el('div', { class: 'org-grid' },
        el('section', { class: 'panel org-main' }, tree, rootDrop),
        el('aside', { class: 'org-side' }, el('section', { class: 'panel org-pane' }, detail), el('section', { class: 'panel org-pane' }, loose))));

    // ------------------------------------------------------------ server calls
    async function call(path, opts, ok) {
      try {
        const r = await api(path, opts);
        S = r;
        paint();
        if (ok) toast(ok);
        return r;
      } catch (e) { toast(e.message, true); paint(); return null; }
    }
    const moveUnit = (id, parent_id, index) => call(`/api/org/units/${id}/move`, { method: 'PUT', body: { parent_id, index } });
    const placePerson = (id, unit_id) => call(`/api/org/people/${id}`, { method: 'PUT', body: { unit_id } },
      unit_id ? _t('{0} → {1}', nameOf(id), uById(unit_id)?.name) : _t('{0} → 未分配', nameOf(id)));
    const setHead = (unit, head_id) => call(`/api/org/units/${unit}`, { method: 'PUT', body: { head_id } },
      head_id ? _t('{0} 的主管：{1}', uById(unit)?.name, nameOf(head_id)) : _t('{0}：主管出缺', uById(unit)?.name));
    const addMember = (unit, user_id, role, extra = {}) => call(`/api/org/units/${unit}/members`, { method: 'POST', body: { user_id, role, ...extra } },
      role === 'acting' ? _t('{0}：{1} 代理主管', uById(unit)?.name, nameOf(user_id)) : _t('{0}：{1} 兼任', uById(unit)?.name, nameOf(user_id)));
    const dropMember = (unit, user_id, role) => call(`/api/org/units/${unit}/members/${user_id}/${role}`, { method: 'DELETE' });

    // ------------------------------------------------------------ drag and drop
    const clearDrop = () => document.querySelectorAll('.org-drop-before, .org-drop-after, .org-drop-inside, .org-drop-head, .org-loose.over, .org-root-drop.over')
      .forEach(n => n.classList.remove('org-drop-before', 'org-drop-after', 'org-drop-inside', 'org-drop-head', 'over'));
    const startDrag = (e, d) => {
      drag = d;
      e.dataTransfer.effectAllowed = 'copyMove';
      e.dataTransfer.setData('text/plain', `${d.kind}:${d.id}`);
      requestAnimationFrame(() => document.body.classList.add('org-dragging', d.kind === 'unit' ? 'org-drag-unit' : 'org-drag-person'));
    };
    document.addEventListener('dragend', () => { drag = null; clearDrop(); document.body.classList.remove('org-dragging', 'org-drag-unit', 'org-drag-person'); });

    function unitDropZone(row, u) {
      const pos = e => {
        const r = row.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
        return y < .28 ? 'before' : y > .72 ? 'after' : 'inside';
      };
      row.addEventListener('dragover', e => {
        if (!drag) return;
        if (drag.kind === 'unit' && (drag.id === u.id || isBelow(u.id, drag.id))) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = drag.kind === 'person' && (e.ctrlKey || e.metaKey) ? 'copy' : 'move';
        const cls = drag.kind === 'unit' ? 'org-drop-' + pos(e) : e.target.closest('.org-head-slot') ? 'org-drop-head' : 'org-drop-inside';
        if (!row.classList.contains(cls)) { clearDrop(); row.classList.add(cls); }
      });
      row.addEventListener('dragleave', e => { if (!row.contains(e.relatedTarget)) row.classList.remove('org-drop-before', 'org-drop-after', 'org-drop-inside', 'org-drop-head'); });
      row.addEventListener('drop', e => {
        if (!drag) return;
        e.preventDefault();
        const d = drag; clearDrop();
        if (d.kind === 'unit') {
          const p = pos(e);
          if (p === 'inside') { collapsed.delete(u.id); saveCollapsed(); return moveUnit(d.id, u.id, null); }
          const sibs = kids(u.parent_id ?? null).filter(x => x.id !== d.id);
          const i = sibs.findIndex(x => x.id === u.id);
          return moveUnit(d.id, u.parent_id ?? null, p === 'before' ? i : i + 1);
        }
        if (e.target.closest('.org-head-slot')) return setHead(u.id, d.id);
        if (e.ctrlKey || e.metaKey) return addMember(u.id, d.id, 'concurrent');
        if (d.as === 'concurrent' && d.from) {                     // a 兼任 moved to another department
          return dropMember(d.from, d.id, 'concurrent').then(() => addMember(u.id, d.id, 'concurrent'));
        }
        if (pById(d.id)?.unit_id === u.id) return;
        collapsed.delete(u.id); saveCollapsed();
        return placePerson(d.id, u.id);
      });
    }
    const isBelow = (unitId, maybeParent) => {             // is unitId inside maybeParent's subtree?
      for (let x = uById(unitId), n = 0; x && n < 100; x = uById(x.parent_id), n++) if (x.parent_id === maybeParent) return true;
      return false;
    };
    rootDrop.addEventListener('dragover', e => { if (drag?.kind === 'unit') { e.preventDefault(); rootDrop.classList.add('over'); } });
    rootDrop.addEventListener('dragleave', () => rootDrop.classList.remove('over'));
    rootDrop.addEventListener('drop', e => { if (drag?.kind !== 'unit') return; e.preventDefault(); const id = drag.id; clearDrop(); moveUnit(id, null, null); });
    loose.addEventListener('dragover', e => { if (drag?.kind === 'person') { e.preventDefault(); loose.classList.add('over'); } });
    loose.addEventListener('dragleave', e => { if (!loose.contains(e.relatedTarget)) loose.classList.remove('over'); });
    loose.addEventListener('drop', e => {
      if (drag?.kind !== 'person') return;
      e.preventDefault();
      const d = drag; clearDrop();
      if (d.as === 'concurrent' && d.from) return dropMember(d.from, d.id, 'concurrent');
      placePerson(d.id, null);
    });

    // ------------------------------------------------------------ pieces
    const match = s => !q || (s || '').toLowerCase().includes(q);
    function chip(p, { as = 'primary', from = null, head = false, m = null } = {}) {
      const tags = [];
      if (head) tags.push(el('small', { class: 'org-tag head', text: _t('主管') }));
      if (as === 'concurrent') tags.push(el('small', { class: 'org-tag con', text: _t('兼任') }));
      if (m && (m.date_from || m.date_to)) tags.push(el('small', { class: 'org-tag when' + (m.now ? '' : ' off'), title: m.now ? '' : _t('不在期間內'), text: `${m.date_from || '…'}~${m.date_to || '…'}` }));
      const unitName = p.unit_id ? uById(p.unit_id)?.name : null;
      if (as === 'primary' && p.unit_source === 'ad' && p.ad_department && unitName && p.ad_department !== unitName) {
        tags.push(el('small', { class: 'org-tag manual', title: _t('AD 上的部門已改為「{0}」，組織架構沒有同名的部門：請把他拖到正確的部門，或把部門改名', p.ad_department), text: _t('AD：{0}', p.ad_department) }));
      }
      if (as === 'primary' && p.manager_source === 'manual') tags.push(el('small', { class: 'org-tag manual', title: _t('上級是在「帳號管理」手動指定的，不依組織架構'), text: _t('例外') }));
      if (!p.active) tags.push(el('small', { class: 'org-tag offline', text: _t('停用') }));
      const boss = p.manager_id ? nameOf(p.manager_id) : null;
      const c = el('button', { type: 'button', class: 'org-person' + (sel?.kind === 'person' && sel.id === p.id ? ' sel' : '') + (q && match(p.name + p.username) ? ' hit' : '') + (p.active ? '' : ' is-off'),
        draggable: as === 'acting' ? 'false' : 'true', title: [p.name, p.username, boss ? _t('上級：{0}', boss) : _t('沒有上級'), p.ad_department ? _t('AD 部門：{0}', p.ad_department) : ''].filter(Boolean).join('\n') },
        TT.avatar({ username: p.username, name: p.name }, 22), el('span', { class: 'org-pname', text: p.name }), ...tags);
      if (as !== 'acting') c.addEventListener('dragstart', e => { e.stopPropagation(); startDrag(e, { kind: 'person', id: p.id, from, as }); });
      c.addEventListener('click', e => { e.stopPropagation(); sel = { kind: 'person', id: p.id }; paint(); reveal(); });
      return c;
    }
    function count(uid) {                                  // people in the department and below
      let n = 0;
      const walk = id => { n += peopleIn(id).length + (uById(id)?.head_id ? 1 : 0); kids(id).forEach(k => walk(k.id)); };
      walk(uid);
      return n;
    }
    function hitBelow(uid) {
      const u = uById(uid);
      if (match(u.name) || peopleIn(uid).some(p => match(p.name + p.username)) || (u.head_id && match(nameOf(u.head_id) + (pById(u.head_id)?.username || '')))) return true;
      return kids(uid).some(k => hitBelow(k.id));
    }
    function unitNode(u, depth) {
      if (q && !hitBelow(u.id)) return null;
      const shut = !q && collapsed.has(u.id);
      const sub = kids(u.id);
      const head = u.head_id ? pById(u.head_id) : null;
      const acting = membersOf(u.id, 'acting');
      const conc = membersOf(u.id, 'concurrent');
      const people = peopleIn(u.id);
      const toggle = el('button', { class: 'org-toggle', type: 'button', 'aria-label': shut ? _t('展開') : _t('收合'), text: sub.length || people.length || conc.length ? (shut ? '▸' : '▾') : '·' });
      toggle.addEventListener('click', e => { e.stopPropagation(); shut ? collapsed.delete(u.id) : collapsed.add(u.id); saveCollapsed(); paint(); });
      const headSlot = el('span', { class: 'org-head-slot' + (head && head.active ? '' : ' vacant'), title: _t('主管：把人拖到這裡設為主管') },
        head ? chip(head, { head: true }) : el('span', { class: 'org-vacant', text: _t('主管出缺') }),
        head && !head.active ? el('small', { class: 'org-tag offline', text: _t('出缺') }) : null);
      const actChips = acting.map(m => { const p = pById(m.user_id); return p ? el('span', { class: 'org-acting' + (m.now ? '' : ' later') }, el('small', { text: _t('代理') }), chip(p, { as: 'acting', from: u.id, m })) : null; });
      const add = el('button', { class: 'icon-btn org-add', type: 'button', title: _t('新增下層部門'), html: svg('plus') });
      add.addEventListener('click', e => { e.stopPropagation(); newUnit(u.id); });
      const row = el('div', { class: 'org-row' + (sel?.kind === 'unit' && sel.id === u.id ? ' sel' : '') + (q && match(u.name) ? ' hit' : ''),
        draggable: 'true', role: 'treeitem', 'aria-expanded': String(!shut), style: { '--d': depth } },
        toggle, el('span', { class: 'org-uname', text: u.name }),
        el('small', { class: 'org-count', title: _t('含下層部門的人數'), text: count(u.id) }),
        headSlot, ...actChips.filter(Boolean), add);
      row.addEventListener('dragstart', e => { if (e.target !== row) return; startDrag(e, { kind: 'unit', id: u.id }); });
      row.addEventListener('click', () => { sel = { kind: 'unit', id: u.id }; paint(); reveal(); });
      unitDropZone(row, u);
      const box = el('div', { class: 'org-node' }, row);
      if (!shut) {
        const ppl = [...people.map(p => chip(p)), ...conc.map(m => pById(m.user_id) && chip(pById(m.user_id), { as: 'concurrent', from: u.id, m })).filter(Boolean)];
        if (ppl.length) box.append(el('div', { class: 'org-people', style: { '--d': depth } }, ...ppl));
        if (sub.length) box.append(el('div', { class: 'org-kids' }, ...sub.map(k => unitNode(k, depth + 1)).filter(Boolean)));
      }
      return box;
    }

    // ------------------------------------------------------------ side panes
    function personPicker(onPick, placeholder) {
      const inp = el('input', { class: 'input input-sm', placeholder, 'aria-label': placeholder });
      const list = el('div', { class: 'org-pick', hidden: true });
      const show = () => {
        const k = inp.value.trim().toLowerCase();
        const hits = S.people.filter(p => p.active && (!k || (p.name + ' ' + p.username).toLowerCase().includes(k))).slice(0, 8);
        list.replaceChildren(...hits.map(p => {
          const b = el('button', { type: 'button', class: 'org-pick-row' }, TT.avatar({ username: p.username, name: p.name }, 20), el('span', { text: p.name }),
            el('small', { class: 'hint', text: p.unit_id ? uById(p.unit_id)?.name || '' : _t('未分配') }));
          b.addEventListener('mousedown', e => e.preventDefault());
          b.addEventListener('click', () => { list.hidden = true; inp.value = ''; onPick(p); });
          return b;
        }));
        list.hidden = !hits.length;
      };
      inp.addEventListener('input', show);
      inp.addEventListener('focus', show);
      inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); list.querySelector('button')?.click(); } });
      return el('div', { class: 'org-picker' }, inp, list);
    }
    function memberBlock(u, role) {
      const title = role === 'acting' ? _t('代理主管') : _t('兼任');
      const tip = role === 'acting'
        ? _t('主管請假或出缺時由代理人帶領：期間內代理人看得到、改得到整個部門（含下層）的卡片；主管出缺時代理人就是部門成員的上級。不填日期＝一直有效。')
        : _t('同時屬於這個部門的人：這個部門的主管也是他的上級（看得到、改得到他的卡片），原本的部門不變。');
      const from = el('input', { class: 'input input-sm', type: 'date', 'aria-label': _t('開始日') });
      const to = el('input', { class: 'input input-sm', type: 'date', 'aria-label': _t('結束日') });
      const rows = membersOf(u.id, role).map(m => {
        const x = el('button', { class: 'icon-btn danger', type: 'button', 'aria-label': _t('移除'), html: svg('x') });
        x.addEventListener('click', () => dropMember(u.id, m.user_id, role));
        return el('div', { class: 'org-mrow' + (m.now ? '' : ' later') }, TT.avatar({ username: pById(m.user_id)?.username, name: nameOf(m.user_id) }, 22),
          el('span', { text: nameOf(m.user_id) }), el('small', { class: 'hint', text: m.date_from || m.date_to ? `${m.date_from || '…'} ~ ${m.date_to || '…'}${m.now ? '' : _t('（不在期間內）')}` : _t('一直有效') }), x);
      });
      return el('div', { class: 'org-block' }, el('h4', {}, title, TT.helpTip(tip)), ...rows,
        el('div', { class: 'org-addrow' }, personPicker(p => addMember(u.id, p.id, role, { date_from: from.value || null, date_to: to.value || null }), _t('＋ 加入（輸入姓名）')),
          el('span', { class: 'org-dates', title: _t('期間（選填）') }, from, el('span', { text: '~' }), to)));
    }
    function unitPane(u) {
      const name = el('input', { class: 'input', value: u.name, maxlength: '60', 'aria-label': _t('部門名稱') });
      const rename = () => { if (name.value.trim() && name.value.trim() !== u.name) call(`/api/org/units/${u.id}`, { method: 'PUT', body: { name: name.value.trim() } }, _t('已改名')); };
      name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
      name.addEventListener('blur', rename);
      const head = u.head_id ? pById(u.head_id) : null;
      const clearHead = el('button', { class: 'kb-link-btn', type: 'button', text: _t('設為出缺') });
      clearHead.addEventListener('click', () => setHead(u.id, 0));
      const del = el('button', { class: 'btn btn-danger btn-sm', type: 'button', html: svg('trash') + _t('刪除部門') });
      del.addEventListener('click', async () => {
        if (await confirmDialog(_t('刪除「{0}」？', u.name), _t('底下的部門與人員會移到上一層，兼任與代理設定一併移除。'), _t('刪除'))) {
          sel = null;
          call(`/api/org/units/${u.id}`, { method: 'DELETE' }, _t('已刪除部門'));
        }
      });
      const sub = el('button', { class: 'btn btn-sm', type: 'button', html: svg('plus') + _t('新增下層部門') });
      sub.addEventListener('click', () => newUnit(u.id));
      const eff = u.working_head ? pById(u.working_head) : null;
      const ppl = peopleIn(u.id);
      return [el('h3', { class: 'org-pane-h' }, el('span', { class: 'org-ico', html: svg('users') }), el('span', { text: _t('部門') })),
        el('p', { class: 'hint org-path', text: u.path }),
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('名稱') }), name),
        el('div', { class: 'org-block' }, el('h4', {}, _t('主管'), TT.helpTip(_t('部門成員的上級就是這位主管；主管的上級是上一層部門的主管。出缺時成員接到再上一層的主管，不會斷掉。'))),
          head ? el('div', { class: 'org-mrow' }, TT.avatar({ username: head.username, name: head.name }, 22), el('span', { text: head.name }), head.active ? null : el('small', { class: 'org-tag offline', text: _t('停用') }), clearHead)
            : el('p', { class: 'hint', text: eff ? _t('出缺，目前由 {0} 代理', eff.name) : _t('出缺：成員的上級是再上一層部門的主管') }),
          personPicker(p => setHead(u.id, p.id), head ? _t('更換主管（輸入姓名）') : _t('指定主管（輸入姓名）'))),
        memberBlock(u, 'acting'),
        memberBlock(u, 'concurrent'),
        el('div', { class: 'org-block' }, el('h4', { text: _t('成員（{0}）', ppl.length) }),
          ppl.length ? el('div', { class: 'org-mlist' }, ...ppl.map(p => el('div', { class: 'org-mrow' }, TT.avatar({ username: p.username, name: p.name }, 20), el('span', { text: p.name }),
            el('small', { class: 'hint', text: p.manager_id ? _t('上級 {0}', nameOf(p.manager_id)) + (p.manager_source === 'manual' ? _t('（例外）') : '') : _t('沒有上級') }))))
            : el('p', { class: 'hint', text: _t('還沒有成員：把人拖到左邊這個部門上。') })),
        el('div', { class: 'org-pane-foot' }, sub, del)];
    }
    function personPane(p) {
      const home = homeOf(p);
      const conc = S.members.filter(m => m.user_id === p.id && m.role === 'concurrent');
      const acts = S.members.filter(m => m.user_id === p.id && m.role === 'acting');
      const heads = S.units.filter(u => u.head_id === p.id);
      const out = el('button', { class: 'btn btn-sm', type: 'button', text: _t('移到未分配') });
      out.addEventListener('click', () => placePerson(p.id, null));
      const auto = p.manager_source === 'manual' ? el('button', { class: 'btn btn-sm', type: 'button', text: _t('上級改回依組織架構') }) : null;
      auto?.addEventListener('click', async () => {
        try { await api(`/api/users/${p.id}`, { method: 'PUT', body: { manager: '@ad' } }); S = await api('/api/org'); paint(); toast(_t('{0} 的上級改回依組織架構', p.name)); }
        catch (e) { toast(e.message, true); }
      });
      const unitSel = el('select', { class: 'select', 'aria-label': _t('部門') }, el('option', { value: '', text: _t('（未分配）') }),
        ...S.units.slice().sort((a, b) => a.path.localeCompare(b.path)).map(u => el('option', { value: String(u.id), text: u.path })));
      unitSel.value = p.unit_id ? String(p.unit_id) : '';
      unitSel.addEventListener('change', () => placePerson(p.id, unitSel.value ? +unitSel.value : null));
      const line = (k, v) => el('div', { class: 'org-kv' }, el('span', { class: 'hint', text: k }), el('span', {}, v));
      return [el('h3', { class: 'org-pane-h' }, TT.avatar({ username: p.username, name: p.name }, 28), el('span', { text: p.name }), p.active ? null : el('small', { class: 'org-tag offline', text: _t('停用') })),
        el('p', { class: 'hint', text: p.username }),
        el('label', { class: 'field' }, el('span', { class: 'field-label', text: _t('部門') }), unitSel),
        line(_t('上級'), p.manager_id ? `${nameOf(p.manager_id)}${p.manager_source === 'manual' ? _t('（例外：在帳號管理手動指定）') : p.manager_source === 'org' ? _t('（依組織架構）') : p.manager_source ? _t('（依 AD）') : ''}` : _t('沒有上級')),
        heads.length ? line(_t('主管'), heads.map(u => u.name).join(_t('、'))) : null,
        conc.length ? line(_t('兼任'), conc.map(m => uById(m.unit_id)?.name).join(_t('、'))) : null,
        acts.length ? line(_t('代理主管'), acts.map(m => uById(m.unit_id)?.name + (m.date_from || m.date_to ? _t('（{0}~{1}）', m.date_from || '…', m.date_to || '…') : '')).join(_t('、'))) : null,
        p.ad_department ? line(_t('AD 部門'), p.ad_department) : null,
        home == null ? el('p', { class: 'hint', text: _t('還沒放進組織架構：上級與部門依 AD。') }) : null,
        el('div', { class: 'org-pane-foot' }, auto, p.unit_id ? out : null)].filter(Boolean);
    }
    // stacked layout (phone, tablet): the detail pane is below the whole tree, so bring it into view after a tap
    function reveal() { if (matchMedia('(max-width: 960px)').matches) detail.closest('.org-pane').scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    function paintDetail() {
      const u = sel?.kind === 'unit' ? uById(sel.id) : null;
      const p = sel?.kind === 'person' ? pById(sel.id) : null;
      if (!u && !p) {
        detail.replaceChildren(el('h3', { class: 'org-pane-h' }, el('span', { class: 'org-ico', html: svg('users') }), el('span', { text: _t('詳細') })),
          el('p', { class: 'hint', text: _t('點一個部門或人員，在這裡設定主管、兼任、代理主管與部門。') }));
        return;
      }
      detail.replaceChildren(...(u ? unitPane(u) : personPane(p)));
    }
    function paintLoose() {
      const list = S.people.filter(p => homeOf(p) == null && match(p.name + p.username));
      loose.replaceChildren(el('h3', { class: 'org-pane-h' }, el('span', { class: 'org-ico', html: svg('user') }), el('span', { text: _t('未分配（{0}）', S.people.filter(p => homeOf(p) == null).length) }),
        TT.helpTip(_t('還沒放進組織架構的人：上級與部門依 AD。拖到左邊的部門就放進去；把人拖回這裡＝移出組織架構。'))),
        list.length ? el('div', { class: 'org-loose-list' }, ...list.map(p => chip(p))) : el('p', { class: 'hint', text: q ? _t('沒有符合的人') : _t('所有人都已分配。') }));
    }
    function paint() {
      if (!body.isConnected) return;
      const scroll = tree.scrollTop;
      const tops = kids(null);
      tree.replaceChildren(...(tops.length ? tops.map(u => unitNode(u, 0)).filter(Boolean) : [el('div', { class: 'empty small' },
        el('div', { class: 'empty-icon', text: '🏢' }), el('h3', { text: _t('還沒有組織架構') }),
        el('p', { class: 'hint', text: _t('按「從 AD 部門建立」把 AD 的部門與人員帶進來，或按「新增部門」從頭建立，再拖曳調整上下層。') }))]));
      if (q && !tree.querySelector('.org-node')) tree.append(el('p', { class: 'hint', text: _t('沒有符合的部門或人員') }));
      tree.scrollTop = scroll;
      const placed = S.people.filter(p => homeOf(p) != null).length;
      const manual = S.people.filter(p => p.manager_source === 'manual' && homeOf(p) != null);
      if (manual.length) {
        const fix = el('button', { class: 'btn btn-sm btn-primary', type: 'button', text: _t('全部改回依組織架構') });
        fix.addEventListener('click', async () => {
          if (await confirmDialog(_t('{0} 人的上級改回依組織架構？', manual.length), _t('這些人的上級是之前在「帳號管理」手動指定的（標示「例外」），所以不跟著組織架構。改回後，上級一律由部門主管推算。'), _t('全部改回'), false))
            call('/api/org/auto-managers', { method: 'POST' }, _t('已改回依組織架構'));
        });
        exceptions.replaceChildren(el('div', { class: 'org-notice' }, el('span', { text: _t('{0} 人的上級是在「帳號管理」手動指定的（例外），不依組織架構推算。', manual.length) }), fix));
      } else exceptions.replaceChildren();
      stats.replaceChildren(el('span', { class: 'badge', text: _t('{0} 個部門', S.units.length) }), el('span', { class: 'badge', text: _t('已分配 {0} / {1} 人', placed, S.people.length) }),
        ...(S.units.some(u => !u.working_head) ? [el('span', { class: 'badge badge-warn', text: _t('{0} 個部門主管出缺', S.units.filter(u => !u.working_head).length) })] : []));
      paintDetail(); paintLoose();
    }

    async function newUnit(parent_id) {
      const inp = el('input', { class: 'input', maxlength: '60', placeholder: _t('部門名稱') });
      const ok = el('button', { class: 'btn btn-primary', type: 'button', text: _t('新增') });
      const wrap = el('div', { class: 'modal' }, el('div', { class: 'modal-card', role: 'dialog', 'aria-modal': 'true' },
        el('div', { class: 'modal-head' }, el('h3', { text: parent_id ? _t('在「{0}」底下新增部門', uById(parent_id)?.name) : _t('新增最上層部門') })),
        el('div', { class: 'modal-body' }, inp), el('div', { class: 'modal-foot' }, ok)));
      const close = () => wrap.remove();
      wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
      const go = async () => {
        if (!inp.value.trim()) return inp.focus();
        const r = await call('/api/org/units', { method: 'POST', body: { name: inp.value.trim(), parent_id } }, _t('已新增「{0}」', inp.value.trim()));
        if (r) { close(); if (parent_id) { collapsed.delete(parent_id); saveCollapsed(); } sel = { kind: 'unit', id: r.created }; paint(); }
      };
      ok.addEventListener('click', go);
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') close(); });
      document.body.append(wrap);
      inp.focus();
    }

    addTop.addEventListener('click', () => newUnit(null));
    seedBtn.addEventListener('click', async () => {
      if (await confirmDialog(_t('從 AD 部門建立？'), _t('每個 AD 部門名稱建立一個最上層部門（已經有同名的就沿用），還沒分配的人放進 AD 上的部門。之後再拖曳調整上下層並指定主管。'), _t('建立'), false))
        call('/api/org/seed', { method: 'POST', body: {} }, _t('已從 AD 部門建立'));
    });
    allOpen.addEventListener('click', () => { collapsed.clear(); saveCollapsed(); paint(); });
    allShut.addEventListener('click', () => { S.units.forEach(u => collapsed.add(u.id)); saveCollapsed(); paint(); });
    search.addEventListener('input', () => { q = search.value.trim().toLowerCase(); paint(); });

    (async () => {
      try { S = await api('/api/org'); paint(); }
      catch (e) { body.append(el('p', { class: 'hint', text: e.message })); }
    })();
  }

  window.TTOrg = { render };
})();
