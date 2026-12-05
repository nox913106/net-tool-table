"""
日報 Daily Progress Report (.xlsx) from the company template, filled in place.

The template (CFXD 日報) is filled at the XML level, never re-saved by a spreadsheet library: its form
check boxes (kept three times over: the sheet's <controls>, a DrawingML shape and a VML shape), threaded
comments, header pictures, print settings and merged cells would not survive otherwise. Only the data
cells change; everything else is the template byte for byte.

  Daily Progress Report  header (業主 … 環安衛經理), 21 risk check boxes, five work sections (事前準備 /
                         現場準備 / 工作 / 問題 / 客戶; 5 rows each, more rows inserted with their own
                         Complete check box), 現場進度 and 備註
  Onsite Picture         header and the photos (a caption row + a picture row each; more pairs added)
  HSEQ                   the statistics table, the IT/SCADA team (more rows added) and other contractors
  the two 危害防止對策 sheets are reference text and stay as they are

fill(template, data, photos) → bytes; read_defaults(template) → what the template itself holds (header,
risk labels and states, HSEQ labels) for the dialog.
"""
import io
import re
import zipfile
from datetime import date, datetime
from typing import Dict, List, Optional, Tuple
from xml.sax.saxutils import escape

MAIN, PICS, HSEQ = "Daily Progress Report", "Onsite Picture", "HSEQ"
EMU = 12700                                       # EMU per point
SECTIONS = [("before", 21), ("live", 28), ("work", 35), ("issue", 42), ("customer", 49)]   # first data row of each
SECTION_ROWS = 5
HEADER = {"employer": "C2", "contractor": "C3", "subcontractor": "C4", "author": "C5", "project_no": "A8",
          "project_name": "C8", "date": "F8", "time": "H8", "location": "I8", "pm": "C9", "ehs": "H9"}
RISK_COLS = [(2, "D"), (5, "G"), (8, "J")]       # check box column (0-based) → label column, rows 11–17
HSEQ_ROWS = list(range(6, 11)) + list(range(12, 20)) + list(range(21, 31)) + list(range(32, 37))
TEAM_FIRST, TEAM_ROWS, OTHER_FIRST, OTHER_ROWS, TOTAL_ROW = 40, 3, 45, 4, 49
CELL = re.compile(r"^([A-Z]+)(\d+)$")


class TemplateError(ValueError):
    pass


def col_num(letters: str) -> int:
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n


def col_name(n: int) -> str:
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def serial(d) -> Optional[float]:
    """date / 'YYYY-MM-DD' → Excel's day number."""
    if not d:
        return None
    if isinstance(d, str):
        d = date.fromisoformat(d[:10])
    if isinstance(d, datetime):
        d = d.date()
    return float((d - date(1899, 12, 30)).days)


def day_fraction(t: str) -> Optional[float]:
    m = re.match(r"^(\d{1,2}):(\d{2})", t or "")
    return (int(m.group(1)) * 3600 + int(m.group(2)) * 60) / 86400 if m else None


# ---------------------------------------------------------------- the package
class Package:
    def __init__(self, data: bytes):
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            raise TemplateError("範本不是 Excel 檔（.xlsx）")
        self.order = z.namelist()
        self.files = {n: z.read(n) for n in self.order}

    def text(self, name: str) -> str:
        return self.files[name].decode("utf-8")

    def put(self, name: str, content):
        if name not in self.files:
            self.order.append(name)
        self.files[name] = content.encode("utf-8") if isinstance(content, str) else content

    def delete(self, name: str):
        self.files.pop(name, None)
        if name in self.order:
            self.order.remove(name)

    def save(self) -> bytes:
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
            for n in self.order:
                if n in self.files:
                    z.writestr(n, self.files[n])
        return out.getvalue()

    def rels(self, part: str) -> Dict[str, Tuple[str, str]]:
        """part's relationships: Id → (Type tail, absolute target)."""
        d, f = part.rsplit("/", 1)
        rp = f"{d}/_rels/{f}.rels"
        out = {}
        if rp not in self.files:
            return out
        for m in re.finditer(r"<Relationship\b([^>]*)/>", self.text(rp)):
            a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
            out[a["Id"]] = (a["Type"].rsplit("/", 1)[-1], resolve(d, a["Target"]))
        return out

    def rels_path(self, part: str) -> str:
        d, f = part.rsplit("/", 1)
        return f"{d}/_rels/{f}.rels"

    def add_rel(self, part: str, rtype: str, target_abs: str) -> str:
        rp = self.rels_path(part)
        x = self.text(rp) if rp in self.files else ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
                                                    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>')
        ids = [int(i) for i in re.findall(r'Id="rId(\d+)"', x)]
        rid = f"rId{max(ids + [0]) + 1}"
        x = x.replace("</Relationships>", f'<Relationship Id="{rid}" Type="{rtype}" Target="{relative(part, target_abs)}"/></Relationships>')
        self.put(rp, x)
        return rid

    def content_override(self, part: str, ctype: str):
        x = self.text("[Content_Types].xml")
        if f'PartName="/{part}"' not in x:
            x = x.replace("</Types>", f'<Override PartName="/{part}" ContentType="{ctype}"/></Types>')
            self.put("[Content_Types].xml", x)

    def content_default(self, ext: str, ctype: str):
        x = self.text("[Content_Types].xml")
        if f'Extension="{ext}"' not in x:
            x = x.replace("<Override", f'<Default Extension="{ext}" ContentType="{ctype}"/><Override', 1)
            self.put("[Content_Types].xml", x)


def resolve(base_dir: str, target: str) -> str:
    if target.startswith("/"):
        return target[1:]
    parts = base_dir.split("/")
    for p in target.split("/"):
        if p == "..":
            parts.pop()
        elif p != ".":
            parts.append(p)
    return "/".join(parts)


def relative(part: str, target_abs: str) -> str:
    a = part.split("/")[:-1]
    b = target_abs.split("/")
    i = 0
    while i < len(a) and i < len(b) - 1 and a[i] == b[i]:
        i += 1
    return "/".join([".."] * (len(a) - i) + b[i:])


# ---------------------------------------------------------------- one sheet
class Sheet:
    def __init__(self, pkg: Package, name: str):
        self.pkg, self.name = pkg, name
        wb = pkg.text("xl/workbook.xml")
        sheets = re.findall(r'<sheet\b[^>]*name="([^"]+)"[^>]*r:id="(rId\d+)"', wb)
        names = [escape_attr_back(n) for n, _ in sheets]
        if name not in names:
            raise TemplateError(f"範本裡找不到「{name}」工作表")
        self.index = names.index(name)
        rid = sheets[self.index][1]
        self.path = pkg.rels("xl/workbook.xml")[rid][1]
        self.xml = pkg.text(self.path)
        r = pkg.rels(self.path)
        self.drawing = next((t for k, (ty, t) in r.items() if ty == "drawing"), None)
        self.vml = None
        m = re.search(r'<legacyDrawing r:id="(rId\d+)"', self.xml)
        if m:
            self.vml = r[m.group(1)][1]
        self.comments = next((t for k, (ty, t) in r.items() if ty == "comments"), None)
        self.threaded = next((t for k, (ty, t) in r.items() if ty == "threadedComment"), None)

    def save(self):
        self.pkg.put(self.path, self.xml)

    # ---- rows and cells
    def _row_span(self, r: int):
        m = re.search(rf'<row r="{r}"[^>]*?(?:/>|>.*?</row>)', self.xml, re.S)
        return m

    def default_height(self) -> float:
        m = re.search(r'defaultRowHeight="([\d.]+)"', self.xml)
        return float(m.group(1)) if m else 15.0

    def height(self, r: int) -> float:
        m = self._row_span(r)
        if m:
            h = re.search(r'\bht="([\d.]+)"', m.group(0)[:300])
            if h:
                return float(h.group(1))
        return self.default_height()

    def cell(self, ref: str) -> Optional[str]:
        col, row = CELL.match(ref).groups()
        m = self._row_span(int(row))
        if not m:
            return None
        c = re.search(rf'<c r="{ref}"[^>]*?(?:/>|>.*?</c>)', m.group(0), re.S)
        return c.group(0) if c else None

    def style(self, ref: str) -> Optional[str]:
        c = self.cell(ref)
        m = re.search(r'\bs="(\d+)"', c or "")
        return m.group(1) if m else None

    def set(self, ref: str, value, style: Optional[str] = None):
        """Write a value (str / number / None to clear), keeping the cell's style unless one is given."""
        col, row = CELL.match(ref).groups()
        row = int(row)
        m = self._row_span(row)
        if not m:
            raise TemplateError(f"範本的第 {row} 列不見了（{self.name}）")
        rowxml = m.group(0)
        old = re.search(rf'<c r="{ref}"[^>]*?(?:/>|>.*?</c>)', rowxml, re.S)
        s = style or (re.search(r'\bs="(\d+)"', old.group(0)).group(1) if old and re.search(r'\bs="(\d+)"', old.group(0)) else None)
        sattr = f' s="{s}"' if s else ""
        if value is None or value == "":
            new = f'<c r="{ref}"{sattr}/>'
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            v = repr(float(value)) if isinstance(value, float) and not float(value).is_integer() else str(int(value))
            new = f'<c r="{ref}"{sattr}><v>{v}</v></c>'
        else:
            t = escape(str(value).replace("\r\n", "\n"))
            new = f'<c r="{ref}"{sattr} t="inlineStr"><is><t xml:space="preserve">{t}</t></is></c>'
        if old:
            rowxml = rowxml[:old.start()] + new + rowxml[old.end():]
        else:                                   # keep the cells in column order
            cells = list(re.finditer(r'<c r="([A-Z]+)\d+"[^>]*?(?:/>|>.*?</c>)', rowxml, re.S))
            after = [c for c in cells if col_num(c.group(1)) > col_num(col)]
            if rowxml.endswith("/>"):
                rowxml = rowxml[:-2] + ">" + new + "</row>"
            elif after:
                rowxml = rowxml[:after[0].start()] + new + rowxml[after[0].start():]
            else:
                rowxml = rowxml[:-6] + new + "</row>"
        self.xml = self.xml[:m.start()] + rowxml + self.xml[m.end():]

    def text_of(self, ref: str, shared: List[str]) -> str:
        c = self.cell(ref)
        if not c:
            return ""
        if 't="s"' in c:
            v = re.search(r"<v>(\d+)</v>", c)
            return shared[int(v.group(1))] if v else ""
        if 't="inlineStr"' in c:
            return "".join(re.findall(r"<t[^>]*>([^<]*)</t>", c))
        v = re.search(r"<v>([^<]*)</v>", c)
        return v.group(1) if v else ""

    def set_height(self, r: int, pt: float):
        m = self._row_span(r)
        rowxml = m.group(0)
        head = re.match(r"<row\b[^>]*>", rowxml).group(0)
        if 'ht="' in head:
            nh = re.sub(r'\bht="[\d.]+"', f'ht="{pt:g}"', head)
        else:
            nh = head.replace("<row ", f'<row ht="{pt:g}" ', 1)
        if "customHeight" not in nh:
            nh = nh.replace("<row ", '<row customHeight="1" ', 1)
        self.xml = self.xml.replace(head, nh, 1) if self.xml.count(head) == 1 else self.xml[:m.start()] + nh + rowxml[len(head):] + self.xml[m.end():]

    # ---- objects (form controls, drawings, VML shapes) and the row they sit in
    @staticmethod
    def visual_row(r_from0: int, r_to0: int) -> int:
        return (r_from0 + r_to0) // 2 + 1

    def controls(self) -> List[dict]:
        """Form check boxes: shapeId, rId, column (0-based), visual row (1-based)."""
        out = []
        for m in re.finditer(r'<control shapeId="(\d+)" r:id="(rId\d+)" name="([^"]*)">.*?</control>', self.xml, re.S):
            rows = [int(x) for x in re.findall(r"<xdr:row>(\d+)</xdr:row>", m.group(0))]
            cols = [int(x) for x in re.findall(r"<xdr:col>(\d+)</xdr:col>", m.group(0))]
            out.append({"id": int(m.group(1)), "rid": m.group(2), "name": m.group(3), "col": cols[0],
                        "row": self.visual_row(rows[0], rows[1])})
        return out

    def checkbox(self, shape_id: int, checked: bool):
        ctrl = next(c for c in self.controls() if c["id"] == shape_id)
        part = self.pkg.rels(self.path)[ctrl["rid"]][1]
        x = self.pkg.text(part)
        x = re.sub(r'\s+checked="[^"]*"', "", x)
        if checked:
            x = x.replace('objectType="CheckBox"', 'objectType="CheckBox" checked="Checked"', 1)
        self.pkg.put(part, x)
        if self.vml:
            v = self.pkg.text(self.vml)
            m = re.search(rf'<v:shape id="_x0000_s{shape_id}".*?</v:shape>', v, re.S)
            if m:
                sh = re.sub(r"\s*<x:Checked>\d</x:Checked>", "", m.group(0))
                if checked:
                    sh = sh.replace("</x:ClientData>", "   <x:Checked>1</x:Checked>\n  </x:ClientData>", 1)
                v = v[:m.start()] + sh + v[m.end():]
                self.pkg.put(self.vml, v)

    # ---- inserting rows
    def insert_rows(self, after: int, n: int, src: int, clone_controls: bool = False) -> List[int]:
        """Insert n rows below `after`, each a copy of row `src` (styles, height, merges, and with clone_controls
        its check box) without values. Everything below moves down. Returns the new row numbers."""
        if n <= 0:
            return []
        added_pt = self.height(src) * n
        # cells and rows below
        def bump_row(m):
            r = int(m.group(1))
            if r <= after:
                return m.group(0)
            row = m.group(0)
            row = re.sub(r'<row r="\d+"', f'<row r="{r + n}"', row, 1)
            return re.sub(r'(<c r="[A-Z]+)(\d+)"', lambda c: f'{c.group(1)}{int(c.group(2)) + n}"', row)
        self.xml = re.sub(r'<row r="(\d+)"[^>]*?(?:/>|>.*?</row>)', bump_row, self.xml, flags=re.S)
        srcxml = self._row_span(src).group(0)
        blank = re.sub(r'<c r="([A-Z]+)\d+"([^>]*?)(?:/>|>.*?</c>)',
                       lambda c: '<c r="%s{R}"%s/>' % (c.group(1), re.sub(r'\s+t="[^"]*"', "", c.group(2))), srcxml, flags=re.S)
        blank = re.sub(r'<row r="\d+"', '<row r="{R}"', blank, 1)
        new_rows = list(range(after + 1, after + n + 1))
        at = self._row_span(after).end()
        self.xml = self.xml[:at] + "".join(blank.replace("{R}", str(r)) for r in new_rows) + self.xml[at:]
        # merged cells: shift, and copy the ones of the source row
        def shift_ref(ref):
            def one(c):
                col, row = CELL.match(c).groups()
                row = int(row)
                return f"{col}{row + n if row > after else row}"
            return ":".join(one(x) for x in ref.split(":"))
        merges = re.findall(r'<mergeCell ref="([^"]+)"/>', self.xml)
        merges = [shift_ref(r) for r in merges]
        for ref in list(merges):
            a, b = (ref.split(":") + [ref])[:2]
            if CELL.match(a).group(2) == str(src) and CELL.match(b).group(2) == str(src):
                ca, cb = CELL.match(a).group(1), CELL.match(b).group(1)
                merges += [f"{ca}{r}:{cb}{r}" for r in new_rows]
        if merges:
            self.xml = re.sub(r"<mergeCells[^>]*>.*?</mergeCells>",
                              f'<mergeCells count="{len(merges)}">' + "".join(f'<mergeCell ref="{r}"/>' for r in merges) + "</mergeCells>",
                              self.xml, flags=re.S)
        self.xml = re.sub(r'<dimension ref="([^"]+)"/>', lambda m: f'<dimension ref="{shift_ref(m.group(1))}"/>', self.xml)
        # objects below move down; the source row's check box is copied
        src_ctrls = [c for c in self.controls() if c["row"] == src] if clone_controls else []
        self._shift_objects(after, n, added_pt)
        self._shift_names(after, n)
        for c in src_ctrls:
            for k, r in enumerate(new_rows, start=1):
                self._clone_control(c, k * 1, r - src)
        return new_rows

    def _shift_anchor_xml(self, x: str, after: int, n: int) -> str:
        rows = [int(v) for v in re.findall(r"<xdr:row>(\d+)</xdr:row>", x)]
        if not rows:
            return x
        vis = self.visual_row(rows[0], rows[-1])
        if vis <= after:
            return x
        return re.sub(r"<xdr:row>(\d+)</xdr:row>", lambda m: f"<xdr:row>{int(m.group(1)) + n}</xdr:row>", x)

    def _shift_objects(self, after: int, n: int, added_pt: float):
        self.xml = re.sub(r"<control\b.*?</control>", lambda m: self._shift_anchor_xml(m.group(0), after, n), self.xml, flags=re.S)
        if self.drawing:
            d = self.pkg.text(self.drawing)
            d = re.sub(r"<xdr:(twoCellAnchor|oneCellAnchor)\b.*?</xdr:\1>", lambda m: self._shift_anchor_xml(m.group(0), after, n), d, flags=re.S)
            self.pkg.put(self.drawing, d)
        if self.vml:
            v = self.pkg.text(self.vml)

            def shape(m):
                sh = m.group(0)
                a = re.search(r"<x:Anchor>\s*([^<]+)</x:Anchor>", sh)
                if a:
                    p = [int(x.strip()) for x in a.group(1).split(",")]
                    if self.visual_row(p[2], p[6]) > after:
                        p[2] += n
                        p[6] += n
                        sh = sh.replace(a.group(0), "<x:Anchor>\n    " + ", ".join(map(str, p)) + "</x:Anchor>")
                        sh = re.sub(r"margin-top:([\d.]+)pt", lambda t: f"margin-top:{float(t.group(1)) + added_pt:g}pt", sh, 1)
                rr = re.search(r"<x:Row>(\d+)</x:Row>", sh)
                if rr and int(rr.group(1)) + 1 > after:
                    sh = sh.replace(rr.group(0), f"<x:Row>{int(rr.group(1)) + n}</x:Row>")
                return sh
            v = re.sub(r"<v:shape\b.*?</v:shape>", shape, v, flags=re.S)
            self.pkg.put(self.vml, v)
        for part in (self.comments, self.threaded):
            if part:
                x = self.pkg.text(part)
                x = re.sub(r'ref="([A-Z]+)(\d+)"', lambda m: f'ref="{m.group(1)}{int(m.group(2)) + n if int(m.group(2)) > after else m.group(2)}"', x)
                self.pkg.put(part, x)

    def print_area_end(self, row: int):
        wb = self.pkg.text("xl/workbook.xml")
        wb = re.sub(rf'(<definedName name="_xlnm.Print_Area" localSheetId="{self.index}">[^<]*?\$)(\d+)(</definedName>)',
                    lambda m: f"{m.group(1)}{max(int(m.group(2)), row)}{m.group(3)}", wb)
        self.pkg.put("xl/workbook.xml", wb)

    def _shift_names(self, after: int, n: int):
        wb = self.pkg.text("xl/workbook.xml")
        qname = re.escape(self.name)

        def refs(r):                            # 'Sheet'!$A$1:$K$58 — every row number of the range
            return r.group(1) + re.sub(r"(\$?[A-Z]+\$?)(\d+)", lambda c: f"{c.group(1)}{int(c.group(2)) + n if int(c.group(2)) > after else c.group(2)}", r.group(2))

        def dn(m):
            body = re.sub(rf"((?:'{qname}'|{qname})!)([^,<]+)", refs, m.group(2))
            return m.group(1) + body + "</definedName>"
        wb = re.sub(r"(<definedName\b[^>]*>)(.*?)</definedName>", dn, wb, flags=re.S)
        self.pkg.put("xl/workbook.xml", wb)

    def _clone_control(self, c: dict, _k: int, dr: int):
        """A copy of check box c, dr rows lower: sheet control + its properties part, DrawingML shape, VML shape."""
        ids = [int(x) for x in re.findall(r'<control shapeId="(\d+)"', self.xml)]
        if self.vml:
            ids += [int(x) for x in re.findall(r'_x0000_s(\d+)', self.pkg.text(self.vml))]
        new_id = max(ids) + 1
        props_old = self.pkg.rels(self.path)[c["rid"]][1]
        nums = [int(x) for x in re.findall(r"ctrlProp(\d+)\.xml", " ".join(self.pkg.files))]
        props_new = f"xl/ctrlProps/ctrlProp{max(nums) + 1}.xml"
        self.pkg.put(props_new, re.sub(r'\s+checked="[^"]*"', "", self.pkg.text(props_old)))
        self.pkg.content_override(props_new, "application/vnd.ms-excel.controlproperties+xml")
        rid = self.pkg.add_rel(self.path, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/ctrlProp", props_new)
        bump = lambda x: re.sub(r"<xdr:row>(\d+)</xdr:row>", lambda m: f"<xdr:row>{int(m.group(1)) + dr}</xdr:row>", x)
        name = f"Check Box {new_id - 1024}"
        # sheet <controls>
        m = re.search(rf'<mc:AlternateContent[^>]*><mc:Choice Requires="x14"><control shapeId="{c["id"]}".*?</mc:AlternateContent>', self.xml, re.S)
        block = m.group(0)
        nb = bump(block).replace(f'shapeId="{c["id"]}"', f'shapeId="{new_id}"').replace(f'r:id="{c["rid"]}"', f'r:id="{rid}"')
        nb = re.sub(r'name="[^"]*"', f'name="{name}"', nb, 1)
        self.xml = self.xml[:m.end()] + nb + self.xml[m.end():]
        # DrawingML shape
        if self.drawing:
            d = self.pkg.text(self.drawing)
            dm = None
            for x in re.finditer(r"<mc:AlternateContent\b.*?</mc:AlternateContent>", d, re.S):
                if f'spid="_x0000_s{c["id"]}"' in x.group(0):
                    dm = x
                    break
            if dm:
                nd = bump(dm.group(0)).replace(f'spid="_x0000_s{c["id"]}"', f'spid="_x0000_s{new_id}"')
                nd = re.sub(r'<xdr:cNvPr id="\d+" name="[^"]*"', f'<xdr:cNvPr id="{new_id}" name="{name}"', nd, 1)
                nd = re.sub(r'<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">.*?</a:ext>', "", nd, flags=re.S)
                d = d[:dm.end()] + nd + d[dm.end():]
                self.pkg.put(self.drawing, d)
        # VML shape
        if self.vml:
            v = self.pkg.text(self.vml)
            vm = re.search(rf'<v:shape id="_x0000_s{c["id"]}".*?</v:shape>', v, re.S)
            if vm:
                sh = vm.group(0).replace(f'id="_x0000_s{c["id"]}"', f'id="_x0000_s{new_id}"')
                sh = re.sub(r"\s*<x:Checked>\d</x:Checked>", "", sh)
                a = re.search(r"<x:Anchor>\s*([^<]+)</x:Anchor>", sh)
                p = [int(x.strip()) for x in a.group(1).split(",")]
                p[2] += dr
                p[6] += dr
                sh = sh.replace(a.group(0), "<x:Anchor>\n    " + ", ".join(map(str, p)) + "</x:Anchor>")
                sh = re.sub(r"margin-top:([\d.]+)pt", lambda t: f"margin-top:{float(t.group(1)) + dr * self.height(c['row']):g}pt", sh, 1)
                sh = re.sub(r"z-index:\d+", f"z-index:{new_id - 1024}", sh, 1)
                v = v[:vm.end()] + sh + v[vm.end():]
                self.pkg.put(self.vml, v)


def escape_attr_back(s: str) -> str:
    return s.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", '"').replace("&apos;", "'")


def shared_strings(pkg: Package) -> List[str]:
    if "xl/sharedStrings.xml" not in pkg.files:
        return []
    x = pkg.text("xl/sharedStrings.xml")
    out = []
    for si in re.findall(r"<si>(.*?)</si>", x, re.S):
        out.append(escape_attr_back("".join(re.findall(r"<t[^>]*>([^<]*)</t>", si))))
    return out


# ---------------------------------------------------------------- what the template holds
def check(template: bytes) -> List[str]:
    """Problems that make a file unusable as this template ([] = fine)."""
    try:
        pkg = Package(template)
        main = Sheet(pkg, MAIN)
        Sheet(pkg, PICS)
        Sheet(pkg, HSEQ)
    except TemplateError as e:
        return [str(e)]
    ss = shared_strings(pkg)
    probs = []
    for ref, want in (("A1", "Daily Progress Report"), ("A20", "Item"), ("A54", "現場進度")):
        if want not in main.text_of(ref, ss):
            probs.append(f"{MAIN}!{ref} 應該是「{want}」")
    boxes = main.controls()
    if len([c for c in boxes if c["col"] == 10]) < 25 or len([c for c in boxes if c["col"] in (2, 5, 8)]) < 21:
        probs.append("勾選框數量不對（工項 25 個、風險 21 個）")
    return probs


def read_defaults(template: bytes) -> dict:
    """The template's own header values, risk labels with their states, HSEQ labels and values — the dialog's
    starting point when nothing was saved for the project yet."""
    pkg = Package(template)
    ss = shared_strings(pkg)
    main, hs = Sheet(pkg, MAIN), Sheet(pkg, HSEQ)
    header = {k: main.text_of(ref, ss).strip() for k, ref in HEADER.items() if k in ("employer", "contractor", "subcontractor", "project_no", "location", "ehs")}
    risks = []
    boxes = main.controls()
    for col, label_col in RISK_COLS:
        for r in range(11, 18):
            b = next((c for c in boxes if c["col"] == col and c["row"] == r), None)
            checked = False
            if b:
                checked = 'checked="Checked"' in pkg.text(pkg.rels(main.path)[b["rid"]][1])
            risks.append({"label": re.sub(r"\s+", " ", main.text_of(f"{label_col}{r}", ss)).strip(), "checked": checked})
    hseq = [{"row": r, "label": re.sub(r"\s+", " ", hs.text_of(f"A{r}", ss)).strip()} for r in HSEQ_ROWS]
    return {"header": header, "risks": risks, "hseq": hseq,
            "hseq_groups": [hs.text_of(f"A{r}", ss).strip() for r in (5, 11, 20, 31)],
            "itp": hs.text_of("A3", ss).strip()}


# ---------------------------------------------------------------- filling
def _date_style(sheet: Sheet, ref: str) -> Optional[str]:
    return sheet.style(ref)


def fill(template: bytes, data: dict, photos: List[Tuple[str, bytes, str]]) -> bytes:
    """data: header{…}, risks[21 bool], sections{before|live|work|issue|customer: [{name, date, author, done}]},
    progress{start_date, start_time, end_date, end_time, delayed, pct}, note,
    hseq{rows{row: [today, total, remarks]}, itp, team[{name, title, start, end, hours, remarks}], others[…]};
    photos [(caption, image bytes, extension)]."""
    pkg = Package(template)
    main = Sheet(pkg, MAIN)
    date_style = main.style("H21") or main.style("F8")
    h = data.get("header") or {}
    for k, ref in HEADER.items():
        v = h.get(k)
        if k == "date":
            main.set(ref, serial(v))
        elif k == "time":
            main.set(ref, day_fraction(v))
        else:
            main.set(ref, v or None)
    # risks
    boxes = main.controls()
    risks = list(data.get("risks") or [])
    i = 0
    for col, _ in RISK_COLS:
        for r in range(11, 18):
            b = next((c for c in boxes if c["col"] == col and c["row"] == r), None)
            if b:
                main.checkbox(b["id"], bool(risks[i]) if i < len(risks) else False)
            i += 1
    # work sections, the lowest first so the rows above keep their numbers
    sections = data.get("sections") or {}
    extra_total = 0
    for key, first in reversed(SECTIONS):
        items = [x for x in (sections.get(key) or []) if (x.get("name") or "").strip()]
        last = first + SECTION_ROWS - 1
        extra = max(0, len(items) - SECTION_ROWS)
        main.insert_rows(last, extra, last, clone_controls=True)
        extra_total += extra
        boxes = main.controls()
        for k in range(max(SECTION_ROWS, len(items))):
            r = first + k
            it = items[k] if k < len(items) else None
            main.set(f"A{r}", k + 1)
            main.set(f"B{r}", it["name"].strip() if it else None)
            main.set(f"H{r}", serial(it.get("date")) if it and it.get("date") else None, style=date_style if it and it.get("date") else None)
            main.set(f"I{r}", (it.get("author") or None) if it else None)
            b = next((c for c in boxes if c["col"] == 10 and c["row"] == r), None)
            if b:
                main.checkbox(b["id"], bool(it and it.get("done")))
    # 現場進度 and 備註 (moved down by the rows added above)
    pr, nr = 56 + extra_total, 58 + extra_total
    p = data.get("progress") or {}
    main.set(f"A{pr}", serial(p.get("start_date")))
    main.set(f"C{pr}", day_fraction(p.get("start_time")))
    main.set(f"E{pr}", serial(p.get("end_date")))
    main.set(f"F{pr}", day_fraction(p.get("end_time")))
    main.set(f"H{pr}", serial(p.get("delayed")) if p.get("delayed") else None, style=main.style(f"E{pr}") if p.get("delayed") else None)
    pct = p.get("pct")
    main.set(f"I{pr}", (float(pct) / 100) if pct not in (None, "") else None)
    note = (data.get("note") or "").strip()      # already plain: prefill converts the description, the box is plain text
    main.set(f"A{nr}", note or None)
    if note:                                     # a longer note gets a taller box (about 110 characters a line)
        lines = sum(max(1, -(-len(x) // 110)) for x in note.split("\n"))
        main.set_height(nr, max(main.height(nr), 15.0 * lines + 9))
    if extra_total:                              # more rows: keep one page wide, let it run onto more pages
        main.xml = re.sub(r"<pageSetup\b([^>]*?)/>", lambda m: "<pageSetup" + re.sub(r'\s+fitToHeight="\d+"', "", m.group(1)) + ' fitToHeight="0"/>', main.xml, 1)
    main.save()
    _fill_pictures(pkg, h, photos)
    _fill_hseq(pkg, data.get("hseq") or {})
    wb = pkg.text("xl/workbook.xml")             # the picture sheet's 專案編號 is a formula: recalculated on opening
    if "fullCalcOnLoad" not in wb:
        wb = re.sub(r"<calcPr\b", '<calcPr fullCalcOnLoad="1"', wb, 1)
        pkg.put("xl/workbook.xml", wb)
    return pkg.save()


def _fill_pictures(pkg: Package, h: dict, photos: List[Tuple[str, bytes, str]]):
    sh = Sheet(pkg, PICS)
    sh.set("C5", h.get("project_name") or None)
    sh.set("E5", serial(h.get("date")))
    sh.set("F5", day_fraction(h.get("time")))
    sh.set("G5", h.get("location") or None)
    a5 = sh.cell("A5")                           # = 'Daily Progress Report'!A8: its last value too
    if a5 and "<f>" in a5:
        nv = escape(h.get("project_no") or "")
        newc = re.sub(r"<v>[^<]*</v>|<v/>", "", a5).replace("</f>", f"</f><v>{nv}</v>")
        sh.xml = sh.xml.replace(a5, newc, 1)
    slots = [(6, 7), (8, 9), (10, 11)]
    n = max(len(photos), 1)
    if n > len(slots):                           # more photos: caption + picture row pairs below
        extra = n - len(slots)
        last_cap, last_pic = slots[-1]
        for k in range(extra):
            base = last_pic + k * 2
            sh.insert_rows(base, 2, last_cap)    # caption and picture rows share the same merges (A:E, F:J)
            sh.set_height(base + 2, sh.height(last_pic))
            slots.append((base + 1, base + 2))
        sh.print_area_end(slots[-1][1])
    for i, (cap, pic) in enumerate(slots):
        sh.set(f"A{cap}", photos[i][0] if i < len(photos) else None)
    sh.save()
    # the pictures themselves
    if not sh.drawing:
        return
    d = pkg.text(sh.drawing)
    anchors = re.findall(r"<xdr:twoCellAnchor\b.*?</xdr:twoCellAnchor>|<xdr:oneCellAnchor\b.*?</xdr:oneCellAnchor>", d, re.S)
    pics = [a for a in anchors if "<xdr:pic>" in a]
    if not pics:
        return
    proto = pics[0]
    col_off = int(re.search(r"<xdr:colOff>(\d+)</xdr:colOff>", proto).group(1))
    row_off = int(re.search(r"<xdr:rowOff>(\d+)</xdr:rowOff>", proto).group(1))
    ext = re.search(r'<a:ext cx="(\d+)" cy="(\d+)"/>', proto)
    max_cx, max_cy = int(ext.group(1)), int(ext.group(2))
    # drop the template's pictures and their files
    rels = pkg.rels(sh.drawing)
    for rid in re.findall(r'r:embed="(rId\d+)"', "".join(pics)):
        if rid in rels:
            pkg.delete(rels[rid][1])
    rp = pkg.rels_path(sh.drawing)
    rx = pkg.text(rp)
    rx = re.sub(r'<Relationship [^>]*Type="[^"]*/image"[^>]*/>', "", rx)
    pkg.put(rp, rx)
    for a in pics:
        d = d.replace(a, "")
    new = []
    for i, (cap, img, extn) in enumerate(photos):
        cap_row, pic_row = slots[i]
        name = f"xl/media/daily_photo{i + 1}.{extn}"
        pkg.put(name, img)
        pkg.content_default(extn, "image/jpeg" if extn == "jpeg" else f"image/{extn}")
        rid = pkg.add_rel(sh.drawing, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", name)
        w, hgt = _image_size(img)
        scale = min(max_cx / w, max_cy / hgt) if w and hgt else 1
        cx, cy = int(w * scale), int(hgt * scale)
        a = proto
        a = re.sub(r"<xdr:twoCellAnchor[^>]*>", '<xdr:oneCellAnchor>', a, 1).replace("</xdr:twoCellAnchor>", "</xdr:oneCellAnchor>")
        a = re.sub(r"<xdr:to>.*?</xdr:to>", f'<xdr:ext cx="{cx}" cy="{cy}"/>', a, 1, flags=re.S)
        a = re.sub(r"<xdr:from>.*?</xdr:from>", f"<xdr:from><xdr:col>0</xdr:col><xdr:colOff>{col_off}</xdr:colOff><xdr:row>{pic_row - 1}</xdr:row><xdr:rowOff>{row_off}</xdr:rowOff></xdr:from>", a, 1, flags=re.S)
        a = re.sub(r'<xdr:cNvPr id="\d+" name="[^"]*"[^>]*?(/?)>', lambda m: f'<xdr:cNvPr id="{100 + i}" name="photo_{i + 1}" descr="{escape(cap or "", {chr(34): "&quot;"})}"{m.group(1)}>', a, 1)
        a = re.sub(r'<a:ext uri="\{FF2B5EF4-FFF2-40B4-BE49-F238E27FC236\}">.*?</a:ext>', "", a, flags=re.S)
        a = re.sub(r'r:embed="rId\d+"', f'r:embed="{rid}"', a)
        a = re.sub(r'<a:ext cx="\d+" cy="\d+"/>', f'<a:ext cx="{cx}" cy="{cy}"/>', a)
        new.append(a)
    d = d.replace("</xdr:wsDr>", "".join(new) + "</xdr:wsDr>")
    pkg.put(sh.drawing, d)


def _image_size(img: bytes) -> Tuple[int, int]:
    try:
        from PIL import Image
        with Image.open(io.BytesIO(img)) as im:
            return im.size
    except Exception:
        return (0, 0)


def _hours(v) -> Optional[str]:
    if v in (None, ""):
        return None
    try:
        f = float(v)
        return f"{f:g}hr"
    except (TypeError, ValueError):
        return str(v)


def _fill_hseq(pkg: Package, hs: dict):
    sh = Sheet(pkg, HSEQ)
    if "itp" in hs:
        sh.set("A3", hs.get("itp") or None)
    rows = hs.get("rows") or {}
    for r in HSEQ_ROWS:
        v = rows.get(str(r)) or rows.get(r) or ["", "", ""]
        today, total, rem = (list(v) + ["", "", ""])[:3]
        for ref, val in ((f"C{r}", today), (f"D{r}", total), (f"F{r}", rem)):
            if isinstance(val, str) and re.fullmatch(r"-?\d+(\.\d+)?", val.strip()):
                val = float(val) if "." in val else int(val)
            sh.set(ref, val if val not in ("",) else None)
    team = [x for x in (hs.get("team") or []) if (x.get("name") or "").strip()]
    others = [x for x in (hs.get("others") or []) if (x.get("name") or "").strip()]
    date_style = sh.style("D40")
    extra_o = max(0, len(others) - OTHER_ROWS)
    sh.insert_rows(OTHER_FIRST + OTHER_ROWS - 1, extra_o, OTHER_FIRST + OTHER_ROWS - 1)
    extra_t = max(0, len(team) - TEAM_ROWS)
    sh.insert_rows(TEAM_FIRST + TEAM_ROWS - 1, extra_t, TEAM_FIRST + TEAM_ROWS - 1)
    other_first = OTHER_FIRST + extra_t
    total = 0.0

    def person_row(r, p):
        nonlocal total
        sh.set(f"A{r}", (p.get("name") or None) if p else None)
        sh.set(f"B{r}", (p.get("title") or None) if p else None)
        sh.set(f"D{r}", serial(p.get("start")) if p and p.get("start") else None, style=date_style if p and p.get("start") else None)
        sh.set(f"F{r}", serial(p.get("end")) if p and p.get("end") else None, style=date_style if p and p.get("end") else None)
        sh.set(f"H{r}", _hours(p.get("hours")) if p else None)
        sh.set(f"I{r}", (p.get("remarks") or None) if p else None)
        try:
            total += float(p.get("hours") or 0) if p else 0
        except (TypeError, ValueError):
            pass
    for k in range(max(TEAM_ROWS, len(team))):
        person_row(TEAM_FIRST + k, team[k] if k < len(team) else None)
    for k in range(max(OTHER_ROWS, len(others))):
        person_row(other_first + k, others[k] if k < len(others) else None)
    sh.set(f"H{TOTAL_ROW + extra_t + extra_o}", _hours(total) if total else None)
    sh.save()
