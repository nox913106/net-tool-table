# Rich-text editor bundle

Card descriptions, subtask descriptions and comments are edited with [Tiptap](https://tiptap.dev) (MIT) and stored as
Markdown. Tiptap ships only ES modules, so it is bundled once into a single file that the pages load with a plain
`<script>` (no build step on the server or in the Windows portable copy, works offline, no `eval` — fits the CSP):

    frontend/assets/vendor/tiptap/tiptap.min.js      global TTRich (Editor, StarterKit, Link, Mention, Markdown, …)
    frontend/assets/vendor/tiptap/THIRD-PARTY-LICENSES.txt

To rebuild (Node 18+), from this folder:

    npm ci
    npm run build

Versions are pinned exactly in package.json; after an upgrade, check the Markdown round trip in the browser
(common.js `richEditor` overrides MarkdownManager.prototype.encodeTextForMarkdown) and update
frontend/assets/vendor/tiptap/VERSION.
