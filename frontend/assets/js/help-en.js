/* IPMS user guide (English) — shown by help.js; same structure as help-zh.js */
window.TT_HELP_EN = [
  {
    id: 'start', icon: 'home', title: 'Getting started',
    intro: 'IPMS puts the department\'s link portal, daily operations to-dos and projects in one system. The sidebar is on the left, the header on top and the task radar in the bottom-right corner.',
    items: [
      { h: 'Signing in', b: `<ul>
        <li>Sign in with your AD account: type just the name; the domain suffix (e.g. <code>@corp.local</code>) is added for you. Local admins and names that already contain <code>@</code> or <code>DOMAIN\\</code> get no suffix.</li>
        <li>When Microsoft Entra ID is set up, you can use “Sign in with Microsoft” (supports MFA).</li>
        <li>A first-time account is a <b>guest</b>: it only sees the public portal links, and a banner asks you to contact a system administrator to be promoted to “User” or above.</li>
      </ul>` },
      { h: 'Header', b: `<ul>
        <li><b>Search…</b> (<kbd>Ctrl</kbd>+<kbd>K</kbd>): finds links and cards, see “Portal → Search”.</li>
        <li><b>Clock</b>: synced with the server; shows the date, ISO week and weekday, next to your IP and public IP.</li>
        <li><b>🔔 Reminders</b>: assignments, @mentions, new comments, due and overdue reminders; the number is how many need attention.</li>
        <li><b>⚡ Low-resource mode</b>: turns off animations and blur, for old PCs or remote desktop.</li>
        <li><b>Theme</b> (monitor / sun / moon): follow system, light, dark.</li>
        <li><b>EN / 中</b>: switches the interface language, saved to your account.</li>
        <li><b>Account menu</b>: profile, admin console (admins), sign out.</li>
      </ul>` },
      { h: 'Sidebar', b: `<ul>
        <li>Home, Favorites, Recent, My work, Task board, Projects, Weekly Review, History, Help, followed by the <b>Public</b> area (shared link folders) and the <b>Personal</b> area (only you see it).</li>
        <li>The red number next to Task board and Projects: your overdue + due-today items.</li>
        <li>The top-left button or <kbd>Ctrl</kbd>+<kbd>B</kbd> collapses it to an icon rail; hover over the rail to see the full sidebar.</li>
      </ul>` },
      { h: 'Keyboard shortcuts', b: `<table>
        <tr><td><kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> or <kbd>/</kbd></td><td>Open search (in a description or comment editor <kbd>Ctrl</kbd>+<kbd>K</kbd> inserts a link and <kbd>/</kbd> is just a slash)</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd></td><td>Collapse / expand the sidebar (bold in an editor)</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>B</kbd> / <kbd>I</kbd> (editor)</td><td>Bold / italic</td></tr>
        <tr><td><kbd>Shift</kbd>+<kbd>Enter</kbd> (editor)</td><td>Line break (<kbd>Enter</kbd> starts a new paragraph)</td></tr>
        <tr><td><kbd>Esc</kbd></td><td>Close the dialog or menu on top (the ones below stay), leave focus mode, end selection</td></tr>
        <tr><td><kbd>Ctrl</kbd>/<kbd>⌘</kbd>+click a card</td><td>Enter selection mode and tick the card</td></tr>
        <tr><td><kbd>Ctrl</kbd>+<kbd>Enter</kbd></td><td>Send a comment or reply; “Done” while editing a description. It does not save the whole card: cards and subtasks have no Save button, each field saves as it changes</td></tr>
        <tr><td><kbd>Enter</kbd> (title, name, date and similar fields)</td><td>Save the field you are changing; <kbd>Esc</kbd> puts the old value back</td></tr>
        <tr><td><kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd></td><td>Reorder subtasks (in the card editor's subtask list, at every level)</td></tr>
        <tr><td><kbd>Shift</kbd>+<kbd>Enter</kbd> (in search)</td><td>Open the full results page</td></tr>
        <tr><td><kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> (task window)</td><td>Same level, up a level, down a level; <kbd>/</kbd> searches the subtasks (when not in a box)</td></tr>
      </table>` },
      { h: 'Tutorial videos', b: '“Tutorial videos” on the left: one short video per feature. Click one in the list to play it; you can search, and download the video or its subtitle file. Subtitles are off until you turn them on in the player, and your choice is remembered. A standalone copy downloads a video from the server the first time it is played; after that it also plays offline. The item is not shown until a system administrator has uploaded videos.' },
      { h: 'Your settings follow your account', b: 'Favorites, recent links, theme, sidebar state, board / Gantt / radar view choices, export format and language are stored in your profile on the server, so they are the same on any PC or browser.' },
      { h: 'Install as an app, mobile', b: 'The install button in the Chrome / Edge address bar (or the install icon in the header) installs IPMS as a standalone window; on a phone use “Add to Home Screen”. Phones, tablets and desktops are all supported.' },
    ],
  },
  {
    id: 'portal', icon: 'folder', title: 'Portal (links)',
    intro: 'The systems, devices, documents and ticket URLs the department uses, organized in folders.',
    items: [
      { h: 'Home', b: 'Home is made of sections: announcements, quick links, task board, favorites, recent, public area, personal area or a specific folder. Administrators choose and order them under “Home layout”.' },
      { h: 'Browsing folders', b: 'Open a folder from the sidebar or a folder card on Home; the breadcrumb takes you back up. Every folder has its own URL, so bookmarks and Back work. Switch between <b>grid / list</b> at the top right.' },
      { h: 'Search', b: `<ul>
        <li>Click “Search…” in the header, press <kbd>Ctrl</kbd>+<kbd>K</kbd> or <kbd>/</kbd>.</li>
        <li>Matches link names, descriptions, URLs, paths and icons, and also <b>board cards</b>: title, description, comments, creator and assignees; type <code>#tag</code> to find cards with that tag.</li>
        <li><kbd>↑</kbd><kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open (a card opens its editor), <kbd>Shift</kbd>+<kbd>Enter</kbd> for all results. Only cards you may see are found; history cases come last.</li>
      </ul>` },
      { h: 'Favorites and recent', b: 'Click ☆ on a link card to add or remove a favorite. Links you opened recently appear in “Recent”. Both are yours only.' },
      { h: 'Personal area: your own links', b: `<ul>
        <li>Click + next to “Personal” in the sidebar to add a link or folder that only you see.</li>
        <li><b>Drag to add</b>: drag the address bar, a link on a page or a bookmark onto the page; the title and site icon are filled in. Drop it on a folder to put it there.</li>
      </ul>` },
      { h: 'Public area', b: 'Maintained by administrators and shared by everyone. Some folders may be limited to certain departments or people; folders you cannot see do not appear in the sidebar, Home or search.' },
      { h: 'Quick links and quick filter', b: 'Quick links on Home are grouped shortcut buttons (e.g. network login pages per site). Clicking a link\'s icon lists every link with the same icon (e.g. all devices of one brand).' },
      { h: 'Local programs (Windows portable)', b: 'Drag a program shortcut (.lnk), URL shortcut (.url) or executable (.exe) into the portal; the path, arguments and icon are read automatically, and clicking the card starts it on this PC. Works only on the PC running the portable edition.' },
    ],
  },
  {
    id: 'board', icon: 'kanban', title: 'Task board',
    intro: 'Daily operations work and project cards live here. One column per status; drag a card to change its status.',
    items: [
      { h: 'Columns (statuses)', b: `<table>
        <tr><td>Recurring</td><td>Daily / weekly … work waiting for this period to be closed</td></tr>
        <tr><td>Overdue</td><td>One-off cards past their due date and not closed move here automatically (shown only when there are some)</td></tr>
        <tr><td>Planning</td><td>Written down; nobody has decided to begin yet</td></tr>
        <tr><td>New</td><td>To be done, not started</td></tr>
        <tr><td>On going</td><td>In progress</td></tr>
        <tr><td>Pending</td><td>Waiting for confirmation or a reply</td></tr>
        <tr><td>On hold</td><td>Stopped for now, to go on later</td></tr>
        <tr><td>Complete</td><td>Done</td></tr>
        <tr><td>Canceled</td><td>Canceled</td></tr>
      </table>Empty columns collapse into a narrow strip; click to expand. You can also drop a card on the strip.` },
      { h: 'Adding a card', b: 'Click “New card” (above the board or at the bottom of a column, which sets that status). Enter a title and click “Create” (or <kbd>Enter</kbd>); fill in other fields now or after creating it: the window stays open and each field then saves as it changes. A new card is assigned to you by default.' },
      { h: 'Moving and ordering', b: 'Drag a card to another column to change its status, or up and down in a column to reorder. The card goes where you see it: with a filter on, the cards that are not shown keep their places. Everyone shares one order. Cards with subtasks get their status calculated automatically (see “Card → Summary cards”), but can still be dragged. When a card with unfinished subtasks is set to Planning or put on hold you are asked first: <b>all of them</b>, or <b>only this card</b>. Completed and canceled subtasks stay as they are. (Only the pages made with Vue ask; the older pages change the card alone.)' },
      { h: 'Setting a card you already have to “Planning”', b: `For work you only want to remember, without having decided to do it, use the status <b>Planning</b>. It makes no difference whether the card is new or old, or has dates:<ul>
        <li>On the board, <b>drag the card to the “Planning” column</b> (left of “New”; a narrow strip while it is empty, which takes cards too).</li>
        <li>Or <b>click the status</b> in the card's editor, the task window or the “Toggle list”, and choose “Planning”.</li>
        <li>For many cards, click “Select / export”, tick them, and use <b>“Status…”</b>.</li>
        <li>For a card with subtasks choose “<b>Set all to Planning</b>”. A subtask added under a card in Planning begins as Planning too.</li>
      </ul>From then on the <b>Weekly Review</b> lists it under “Planning”, in the same week already, until it gets another status. Its start date does not begin it; starting a timer does. Past its due date it moves to “Overdue” like any other card, and returns to Planning when the due date is moved.` },
      { h: 'Filters and views', b: `<ul>
        <li><b>Whose cards</b>: everyone, mine, me and my reports, one report, one department (depending on your permissions).</li>
        <li><b>Project</b>: pick one to see only its project card and the cards that belong to it; “Cards without a project” finds work that belongs to none yet. While a project is picked, a card added on the board belongs to it.</li>
        <li><b>All / Ops / Projects</b>: only changes what is shown; project alerts always stay in the project strip.</li>
        <li><b>Hide complete / canceled</b>: a toggle.</li>
        <li><b>Tags</b>: click a tag on a card to show only cards with it; click again or “Clear” to reset. “Put into project…” beside it puts all cards with this tag into a project at once (see “Many cards into a project”).</li>
      </ul>` },
      { h: 'Search by dates', b: `Click “Dates” (the calendar icon) in the toolbar and pick <b>Today, This week, Next week, This month, Next month, Past 7 days</b> (weeks start on Monday), or type your own “From – To” (either box may stay empty = no limit; a “To” before “From” is pointed out, and “Done” swaps them); tick “Unfinished only” if you like. It finds work with any date in that period: <b>start, due, milestone, actual start, completion</b>, or a period running across the whole range (<b>period overlaps</b>), for cards and subtasks at every level. A summary item with items below it (a project card too) takes its period from them, so only its own actual start and completion count, to avoid repeats.
        <ul>
          <li>The <b>board</b> keeps the cards that match themselves or through a subtask at any level, together with the other filters (whose cards, type, tags, focus, hide done); “N matches” on a card counts its matching subtasks.</li>
          <li>The <b>Gantt</b> lists only the matching items and those above them, scrolls to the start of the range and shades it.</li>
          <li>The list <b>“Work in these dates”</b> above the board is sorted by the earliest matching date; each row shows the matching dates and why, the number, name, path, owner and status. Click a row to open the card or the task window. Its heading folds the list.</li>
          <li>The toolbar then reads “Dates 12/16 – 12/31 ✕”; ✕ clears it. The range stays when you switch layouts or leave the board and come back, and is cleared when the page reloads.</li>
          <li><b>Export report</b> (in the heading of “Work in these dates”, or in the dates popup, which applies the dates you just typed first) downloads the <b>period report</b> (Excel) of these dates. It holds the cards the board shows that match (with whose cards, type, tags, focus and hide done applied); with cards ticked in “Select / export” mode the button reads “Export report (N selected)” and exports only those. It cannot be pressed before dates are chosen or when nothing matches. With dates on, “Export report” of the selection bar offers “Only the dates … (period report)” (ticked at first; untick it for the full report as before; the period report has no MS Project format, and its Gantt sheet draws only the report’s items).</li>
          <li><b>Leaving work out of the report</b>: each row of “Work in these dates” has a box in front (ticked = exported). Untick a row and the report leaves out it and everything under it; untick a card row for the whole card (a card that matches only through its subtasks has no card row: untick its subtasks). Rows left out with an item above them or with their card turn grey, their box cannot be pressed, and they read “Item above left out” or “Whole card left out”. The heading shows “N left out”; “Include all” ticks everything again, “Leave all out” unticks everything. The button reads “Export report (N left out)” and cannot be pressed when everything is left out. This only changes the export: the board, the Gantt chart and the list’s matching items stay as they are. It is kept when you change the dates or the layout, and cleared when you clear the dates or reload the page.</li>
          <li>With dates on, the selection bar has a <b>“Period report”</b> choice: <b>Only the ticked</b> (at first) or <b>All but the ticked</b> = the cards the board shows that match, without the ticked cards (the list marks them “Left out in the selection”, and the button reads “Export report (without N selected)”). “Export report” of the selection bar follows it when “Only the dates” is ticked; without it, it is the usual report of the ticked cards. Ending the selection clears the ticks and so what they left out. The third line of the “Period summary” reads “N left out”, and the matching items are the list’s “N items” less those left out; their time logged and their next-period items are left out too.</li>
          <li>Its first sheet, <b>“Period summary”</b>: the dates (with the year) as the title, who exported it, when and the scope (the board’s filters), then the counts: <b>matching items</b> (cards and subtasks, the same as the list’s “N items”), <b>done in the period</b> (completed on a day in the range), <b>overdue</b> (not closed, due before today and by the end of the range), <b>on going</b> (the other matching items not closed), <b>other closed</b> (completed outside the range, or canceled), <b>time logged</b> (in the range, on the items in the report) and, when the range has an end, the <b>next period</b> (items not closed that start or are due in the period of the same length right after it — listed apart, not counted in the matching items; a range with only an end counts one week). Then <b>people</b> (items owned, done, overdue and time logged in the range for each person, most hours first, with a total) and a list for each part: date, number, item, card / path, owner, status and why it matches.</li>
          <li>The second sheet, <b>“Report”</b>, is the usual report with only the matching items and those above them (the same numbers, no collaborator rows), and only the time logged in the range. It can be imported back with “Import report” as usual: only the items in the file are updated, the others are left as they are. File name: Work-report-start-end-time.xlsx.</li>
        </ul>` },
      { h: 'Layouts', b: `<ul>
        <li><b>Board</b>: one column per status.</li>
        <li><b>Toggle list</b>: one line per card that opens in place (see the next section).</li>
        <li><b>By person</b>: one row per person with status columns; drag to change status, click the row\'s “Add” to create a card assigned to them.</li>
        <li><b>Gantt</b> and <b>Board + Gantt</b>: see “Gantt and scheduling”.</li>
      </ul>` },
      { h: 'Toggle list', b: `<p>Choose “Toggle list” in the layout switch at the top right of the board. Every card is one line; press <b>▶</b> to open it in place: first the description and the number of comments and files (press it for the full window), then the subtasks, each of which opens the same way. A paler arrow means there is nothing inside yet; open it to add a subtask.</p><ul>
          <li><b>Groups</b>: by status (the columns of the board; Complete and Canceled start folded), by project or by owner. “＋” at the right of a group adds a card to it.</li>
          <li><b>Expand to</b>: groups, cards or all, opened or folded to that level at once; you can still change it line by line. The grouping and what is open are kept with your account.</li>
          <li><b>Change it there</b>: press the status, the owner or the dates; it is saved at once. Dates worked out from the subtasks cannot be pressed. For the time of day, reminders, predecessors and the other fields, press the name to open the window.</li>
          <li><b>Add there</b>: type a name in the line under the subtasks and press <kbd>Enter</kbd>, then go on with the next one. “⋯” also has “New subtask”.</li>
          <li><b>Filters</b>: the same as on the board, and so are selecting and exporting. With a period, only what matches is listed, already open; clear the period and the list is as it was.</li>
          <li><b>Keyboard</b>: <kbd>↑</kbd><kbd>↓</kbd> from line to line, <kbd>→</kbd> opens, <kbd>←</kbd> folds or goes up a level.</li>
        </ul><p>Nothing can be dragged here: change the status by pressing it, change the order of cards on the board and that of subtasks in the card or the task window. Cards you may only view cannot be changed here either.</p>` },
      { h: 'People bar', b: 'Above the board: each person with their workload (status-colored squares; ⛔ counts their blocked cards). Click a person to <b>focus</b>: only the cards they own, plus cards they take part in (dashed border, saying what they do). Click again or press <kbd>Esc</kbd> to leave. Managers see all their reports.' },
      { h: 'Project strip', b: 'One line above the board: how many projects are running, how many are late (by up to how many days), how many have problems, this week\'s milestones; click it to open Projects.' },
      { h: 'Workload thresholds', b: 'When a column holds more cards than the threshold, its header says “Heavy” or “Over” (set by administrators; 6 and 9 cards by default).' },
      { h: 'Many cards into a project', b: `<p>No need to set cards one by one, or to let a tag stand for a project:</p><ul>
          <li><b>Cards that have a tag</b>: click the tag to filter, then “Put into project…” in the tag bar. All cards with the tag are listed, also those another filter hides.</li>
          <li><b>Cards without a tag</b>: click “Select / export”, tick them (a whole column, or all shown), then “Put into project…”.</li>
          <li><b>Which project</b>: an existing one, “+ Create a new project”, or “Take out”. Untick the cards in the list that should stay; it also says which cards are in another project now.</li>
          <li><b>Cards that stay</b>: those you may only view (with the account role “PM”, other people's cards you see can be moved too, and their owners are notified), projects themselves, and those already there; the list says why.</li>
          <li><b>Wrong project?</b> “Undo” right after it puts the cards back where they were, except those somebody has changed meanwhile. Later, select them again to take them out or move them to another project.</li>
        </ul><p>The subtasks of a card count towards the project with it (progress, Gantt, project board); the “List” tab of the project page shows only the card itself. Tags, owners and dates stay as they are. If the project has a PM, the window says which PMs will see these cards (see “Projects → PMs and members”).</p>` },
      { h: 'Select and export', b: 'Click “Select / export” or <kbd>Ctrl</kbd>+click a card: tick cards, “Select this column” or “Select all shown”, then “Export report”. <b>“Status…”</b> gives the selected cards one status at once: choose the status, then check which cards will change. For Planning or On hold you can tick the unfinished subtasks to go along; with Complete or Canceled the open subtasks always change too (you see how many first). Cards you may not change, and those that have the status already, are marked and skipped. The button is there in “Board” and “Toggle list”, only on the pages made with Vue. There are also “Put into project…”, “Export by person…”, “Import report…” and “Delete” (deletes the selected cards and projects you may delete, skipping the rest). See “Export and import”.' },
      { h: 'Live updates', b: 'When someone changes a card, your screen updates right away without reloading.' },
    ],
  },
  {
    id: 'numbering', icon: 'list', title: 'Card numbering',
    intro: 'A card and every level of work under it are numbered. The subtask list in the card, the project page list, the Excel report, the Gantt sheet and the MS Project file all use the same rule.',
    items: [
      { h: 'Numbers: a running count', b: 'The “No.” in the Gantt and the project list is a running number: <b>the project (main card) itself is 0</b>, then 1, 2, 3 … down the list (folded rows count too, so opening or closing rows never changes a number). On a project page the project and its attached cards run on; in the board\'s Gantt every card starts again at 0.' },
      { h: 'Level prefix (shown before titles)', b: `<p>Choose “Level prefix” in the editor of a project card (or a card on its own) — <b>once</b> — and every level under it shows that prefix before its title; attached cards follow the project by default and can be changed on their own.</p><table>
        <tr><td><b>Letters & numbers</b> (default)</td><td><code>A</code> / <code>A1</code> / <code>A1-1</code> / <code>A1-1.1</code></td></tr>
        <tr><td><b>Numbered outline</b></td><td><code>1</code> / <code>1.1</code> / <code>1.1.1</code> / <code>1.1.1.1</code></td></tr>
        <tr><td><b>Chinese document style</b></td><td><code>一、</code> / <code>（一）</code> / <code>1.</code> / <code>(1)</code> / <code>a.</code></td></tr>
        <tr><td><b>Phase / task</b></td><td><code>P1</code> (phase) / <code>T1.2</code> (task) / <code>S1.2.3</code> (sub-task) / <code>D1.2.3.4</code> (detail)</td></tr>
        <tr><td><b>No prefix</b></td><td>the title only</td></tr>
      </table><p>The prefix shows in the Gantt, the project list and board, the card's subtask list and the task window. The Excel report and import and the AI<span data-jarvis> / Jarvis</span> item codes keep the letters-and-numbers codes (A, A1, A1-1 …) so an import can tell the levels.</p>` },
      { h: 'Numbers follow the order', b: 'Numbers are worked out from the current order, they are not fixed codes: reorder in the subtask list, or add or delete items, and the numbers after them change. To point at an item outside the system for good, use the report\'s “System ID” column (T12 card, S45 subtask, C7 collaborator).' },
      { h: 'Predecessors and importing', b: `<ul>
        <li>The report's “Predecessors” column uses numbers within the same card, e.g. “A1-2, B1 (+2 days)”; items in other cards or outside the report are written by name in 「…」.</li>
        <li>When you insert a row in Excel, its number says which level it is and where it belongs (in the nearest card above it): the parent of <code>A2</code> is <code>A</code>, the parent of <code>A2-3</code> is <code>A2</code>. The parent row must come before it.</li>
        <li>Files exported by older versions (with the card itself numbered A, or numbers like 1, 1.2, 1.2.3) still import.</li>
      </ul>` },
    ],
  },
  {
    id: 'cardface', icon: 'kanban', title: 'Cards on the board (the card face)',
    intro: 'Every mark on a card, top to bottom, means something; hover over it for the full text.',
    items: [
      { h: 'Cover and title row', b: `<ul>
        <li><b>Cover</b>: the card's first image attachment.</li>
        <li><b>🚩 Flag</b>: high priority.</li>
        <li><b>“Report”</b>: a card of someone who reports to you (only shown to managers); hover to see whether you can view and comment or also edit.</li>
        <li><b>Tags</b>: colored tags; click one to show only cards with it.</li>
      </ul>` },
      { h: 'Project card block', b: `<ul>
        <li><b>◇ Project</b>: a project card — clicking it opens the project page, not the editor.</li>
        <li><b>#N</b>: the project's priority set by management.</li>
        <li><b>N days behind / N days ahead / On time</b>: progress against the baseline.</li>
        <li><b>Problems N</b>: items that are overdue, blocked, in schedule conflict, waiting on another project, in a window conflict or overloaded; hover for the breakdown.</li>
        <li><b>◆ name m/d</b>: the next milestone. The bar and percentage are the whole project's completion.</li>
        <li><b>My work in this project: N ›</b>: items in the project assigned to you.</li>
      </ul>` },
      { h: 'Project link, blocked and description', b: `<ul>
        <li><b>↳ project name</b>: this everyday card belongs to a project; click to open the project page.</li>
        <li><b>⛔ Blocked N days: reason</b>: a red bar, and the card gets a red frame; hover to see who flagged it.</li>
        <li>The first lines of the description show on the card.</li>
      </ul>` },
      { h: 'Date and state marks', b: `<table>
        <tr><td>▶ Starts tomorrow / in N days / on a date</td><td>Before the start date</td></tr>
        <tr><td>▶ Time to start</td><td>The start date has come but the status is still New</td></tr>
        <tr><td>🕒 Due on a date</td><td>Due date still far off (closed cards show their due date too)</td></tr>
        <tr><td>🕒 Due in N days / tomorrow / today</td><td>Due soon (how many days counts as soon is set by an admin, default 2)</td></tr>
        <tr><td>🕒 N days overdue / Overdue (time)</td><td>Past due and not closed, in red</td></tr>
        <tr><td>🔁 Every Monday …</td><td>A recurring card's rule</td></tr>
        <tr><td>🔔</td><td>A reminder is set (hover for when)</td></tr>
      </table>` },
      { h: 'Counts and the progress bar', b: `<ul>
        <li><b>✓ x/y</b>: subtasks done / subtasks (canceled ones not counted), green when all are done; hover for %, hours and the period.</li>
        <li><b>🕒 Timing</b>: you are timing a subtask of this card.</li>
        <li><b>🖼 N</b>: images; <b>📎 N</b>: documents (hover for names).</li>
        <li><b>Progress bar %</b>: (done subtasks + collaborators marked done) ÷ (subtasks not canceled + collaborators).</li>
      </ul>` },
      { h: 'People row', b: `<ul>
        <li>Left: <b>💬 N</b> comments, who is on the card: “creator and N others” when the creator is one of them, otherwise “N responsible” (hover for all names).</li>
        <li>Right: assignees' avatars (up to 4); with nobody assigned, the creator (faded).</li>
      </ul>` },
      { h: 'Task tree button “Subtasks x/y · Collaborators x/y ⧉”', b: 'Opens the task window (see “Task window”). In the expanded tree each subtask shows status, assignee, due date and hours; each collaborator has a “Done” box (the collaborator or anyone who can edit the card can tick it), which counts toward completion. Double-click the tree to open the card editor.' },
      { h: 'In focus mode', b: 'When you focus on someone, cards they take part in but do not lead have a dashed frame, a “Collaborator · Lead: …” header, and a line saying what they do there, e.g. subtask “…”.' },
      { h: 'Working with a card', b: `<ul>
        <li><b>Click</b>, or select it and press <kbd>Enter</kbd>: open the editor (a project card opens its project page).</li>
        <li><b>Drag</b>: to another column = change status, up or down in a column = reorder. Read-only cards cannot be dragged.</li>
        <li><kbd>Ctrl</kbd>/<kbd>⌘</kbd>+click: start selecting with this card; while selecting, click a card or press Space to toggle it.</li>
        <li>“+ New card” at the bottom of a column: type a title and press <kbd>Enter</kbd> to add it to that column (you can keep adding), <kbd>Esc</kbd> to cancel; “More settings…” opens the full form with the title filled in.</li>
        <li>Hovering a read-only card says “Read-only: you can view and comment”.</li>
      </ul>` },
    ],
  },
  {
    id: 'card', icon: 'edit', title: 'Card editor: every field',
    intro: 'Click a card to open its editor. The title, status and priority are at the top; below are four tabs: Content, Comments, Attachments and Activity. <b>Each field saves as soon as it changes; there is no Save button</b>: fields show as text, a click edits one in place, and leaving it or pressing <kbd>Enter</kbd> saves just that field; the bottom of the window reads “All changes saved automatically · time”. Below, every field, button and option from top to bottom.',
    items: [
      { h: 'Title', b: 'Required, up to 200 characters. Click the title to change it; <kbd>Enter</kbd> or clicking elsewhere saves, <kbd>Esc</kbd> puts the old one back. An empty title is not saved: “The title cannot be empty; the previous title is back”.' },
      { h: 'Description', b: 'On the left of the Content tab, shown as text; click the text to edit it with its toolbar. “Done”, clicking outside it or <kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves; <kbd>Esc</kbd> drops the edit. “AI suggestions” next to it can add a suggestion. Type <code>@</code> to pick a colleague: they become a collaborator, can see the card and are notified. Text can be bold, italic, struck through, in bulleted or numbered lists, and have <b>named links</b>: see “Formatting and links” under “Comments, replies and @”.' },
      { h: 'Tags', b: `<ul>
        <li>Type a name and press <kbd>Enter</kbd> or a comma; a leading <code>#</code> is optional.</li>
        <li><kbd>Backspace</kbd> in the empty box removes the last tag; × on a tag removes it.</li>
        <li>“Common:” below lists tags in use; click one to add it. Suggestions also pop up while typing.</li>
        <li>Up to 8 per card, 24 characters each; case does not matter. A name always has the same color (admins can set it).</li>
      </ul>` },
      { h: 'Type: Everyday (ops) / Project', b: `<ul>
        <li><b>Everyday (ops)</b>: daily work. The <b>Project</b> button below the title picks a project: the card then also shows in that project's Gantt and project board; “Not part of a project” removes it. A new card has it as well. For many cards at once, see “Board → Many cards into a project”.</li>
        <li><b>Project</b>: has its own project page (Gantt, project board, list) and appears as a project card on the board. A project cannot belong to another project.</li>
      </ul>` },
      { h: 'Attachments', b: `<ul>
        <li>On the Attachments tab: drag files onto the dashed box or press “Choose files”; you can also paste (<kbd>Ctrl</kbd>+<kbd>V</kbd>) or drop files anywhere on the window (on the Comments tab they go to the comment you are writing). An existing card saves them at once; a new card uploads them when you press “Create”. The number on the tab is the file count.</li>
        <li>Images: PNG, JPG, GIF, WebP, up to 10 MB each; the list shows a thumbnail, the name and the size; the first image is the card cover; click the name for full screen, <kbd>←</kbd><kbd>→</kbd> to browse, <kbd>Esc</kbd> to close.</li>
        <li>Documents: PDF, Word, Excel, PowerPoint, md, json, yaml, toml, txt, py, rs, mermaid, up to 25 MB each. PDF and text open in the browser, Office files download.</li>
        <li>Each row has download and × (remove, after asking). Only people who can see the card can open its files; the server checks each file's content.</li>
      </ul>` },
      { h: 'Activity', b: `<ul>
        <li>The Activity tab lists every change to the card, newest first and grouped by day; each row is a time and a sentence, such as “Wang changed Due from 12/10 to 12/20”.</li>
        <li>It records every card field (for the description only “edited the description”, not the text), subtasks added, deleted, moved and each of their fields (named by their outline number and title), comments and replies (not their text), time entries, attachments, assignees and collaborators marking their part done. A deleted subtask’s entries stay readable.</li>
        <li>When the card or a parent subtask changes on its own because of its subtasks, the row reads “The system (following the subtasks) …”; “The system …” alone is the automatic move to Overdue<span data-jarvis> or Jarvis starting work on its start date</span>. When a standalone copy was offline and it and the server both made the same automatic change, it is listed once after syncing.</li>
        <li>50 rows show at a time; “Load earlier” shows more. The last row is when the card was created, and by whom. Cards created before v26.5.0 have no record of earlier changes and show “The log starts at v26.5.0”.</li>
        <li>When a subtask is turned into a card, both cards get a row: the old card reads “Wang turned subtask "A1 Name" into card #12”, the new one “Turned from subtask "A1 Name" of #2”. Click #12 or #2 to open that card (if you cannot see it, only the number shows).</li>
        <li>While the tab is open, new changes by you or others appear by themselves. Everyone who can see the card can see its activity; entries cannot be changed or deleted and go when the card is deleted. A standalone copy shows the same activity as the server once synced.</li>
      </ul>` },
      { h: 'Assignees', b: `<ul>
        <li>Click the Assignees row under Properties, type a name or account and pick from the list; several people can share a card. × next to an avatar removes them. Each add or removal saves at once.</li>
        <li>Only people allowed to assign can open it: the card\'s <b>creator</b> (a card you created can be assigned or handed over to anyone; they are notified), board admins, department admins and managers; otherwise it says “Unassigned (only the creator, admins or managers can assign)”.</li>
        <li>A new card with nobody assigned is assigned to you.</li>
      </ul>` },
      { h: 'Status', b: `The status button next to the title opens a menu of eight (the current one ticked; picking one saves it): <table>
        <tr><td>Recurring</td><td>A card with a repeat rule, waiting for this round to close; the next one stays in the same project (unless that project is closed)</td></tr>
        <tr><td>Overdue</td><td>Past due and not closed; one-off cards are moved here automatically, and once you move one elsewhere it is not moved back</td></tr>
        <tr><td>Planning</td><td>Written down; nobody has decided to begin yet. Its start date does not begin it. With unfinished subtasks below you are asked whether they change too</td></tr>
        <tr><td>New</td><td>To be done, not started</td></tr>
        <tr><td>On going</td><td>The first time a card goes On going its actual start is recorded</td></tr>
        <tr><td>Pending</td><td>Waiting for a reply or sign-off</td></tr>
        <tr><td>On hold</td><td>Paused; with unfinished subtasks below you are asked whether they go on hold too. To go on later, change each subtask back by itself</td></tr>
        <tr><td>Complete</td><td>Closed; a recurring card schedules the next one; subtasks still open (at every level) become Complete too, and you are told how many first</td></tr>
        <tr><td>Canceled</td><td>Dropped; not counted toward completion; subtasks still open become Canceled too, finished ones stay Complete</td></tr>
      </table>On a card with subtasks the top of the menu says “the status updates by itself; you can also change it” (rules under “Summary cards”).` },
      { h: 'Priority', b: 'The “Priority: …” button next to the status opens Low / Normal / High; picking one saves it. High shows 🚩 on cards and subtasks and ranks higher on the radar.' },
      { h: '⛔ Mark as blocked…', b: `<ul>
        <li>Press ⋯ at the right of the title bar → “⛔ Mark as blocked…”, write where it is stuck and who you are waiting for, then “Mark as blocked” (or <kbd>Enter</kbd>); <kbd>Esc</kbd> or “Cancel” to back out. A reason is required.</li>
        <li>Then a red bar under the title bar shows “⛔ Blocked N days: reason (marked by …)” with “Change reason” and “✅ Unblock”.</li>
        <li>Takes effect at once, adds a comment and notifies the card's people and the lead's manager.</li>
        <li>Anyone who can edit the card can flag or clear it; not shown on closed cards, and cleared automatically when the card closes.</li>
      </ul>` },
      { h: 'Dates: start date', b: `<ul>
        <li>Click the Dates row under Properties: a date plus an optional time. Shortcuts: <b>Today</b>, <b>Tomorrow</b>, <b>Clear</b>. Start and due are saved together when you pick a date, leave a date box or press <kbd>Enter</kbd>.</li>
        <li>When the start date comes and the card is still New, it shows “Time to start” and appears under 🔔.</li>
        <li>Cannot be after the due date (a red message shows under the field and nothing is saved); not used for milestones.</li>
      </ul>` },
      { h: 'Dates: due date', b: `<ul>
        <li>A date plus an optional time; no time = <b>by the end of that day</b>. Shortcuts: <b>Today</b>, <b>Tomorrow</b>, <b>Next Monday</b>, <b>In a week</b>, <b>Clear</b> (clears the time too).</li>
        <li>Past due and not closed, the card turns red “N days overdue” and a one-off card moves to the Overdue column; overdue cards are summed up once a day at 09:30.</li>
        <li>Milestones and repeats need a due date. Clearing the due date of a repeating card asks first and then stops the repeat too.</li>
      </ul>` },
      { h: 'Schedule (Gantt): Milestone', b: 'Click the “Schedule (Gantt)” heading to open or fold it (remembered); folded, it shows the actual start, the number of predecessors, whether it is a milestone, and the days behind the baseline. Ticked, a milestone only has a due date and is drawn as ◆ on the Gantt chart; the start date is not used. Needs a due date. Each schedule field saves as soon as it changes.' },
      { h: 'Schedule: Predecessors', b: `<ul>
        <li>Type in “+ Predecessor” and pick any card or subtask you can see (the list says “card” or “subtask of …”). You can add several.</li>
        <li>Each one shows as a chip: “card” or “sub” + name + “+ N days”. N is how many days after the predecessor finishes this one starts; 0 = the next day, negative allowed (-365 to 365).</li>
        <li>× on a chip removes it. You cannot pick the item itself or make a loop.</li>
        <li>Starting before a predecessor finishes is a <b>schedule conflict</b>, counted in the project's problems and on the radar.</li>
      </ul>` },
      { h: 'Schedule: Shared window', b: 'Shown when admins have set up outages, maintenance windows or change freezes. The list shows each window (name, dates, how many projects it holds, or “freeze”); “No shared window” clears it. Going over the capacity or landing in a freeze is a <b>window conflict</b>. A deleted window shows as “(deleted window)”.' },
      { h: 'Schedule: Actual start', b: 'Filled in the first time the item goes On going or gets time logged; you can correct it. The Gantt draws actual progress from it.' },
      { h: 'Schedule: Baseline', b: `<ul>
        <li>Shows “Planned 12/1–12/31, 3 days late / 2 days early / on time”, or “No baseline yet”.</li>
        <li><b>Set baseline</b>: stores the current start and due dates of the card and all its subtasks as the planned dates, at once. With a baseline the button reads <b>Reset baseline</b> (asks first).</li>
        <li><b>Clear</b>: removes the baseline.</li>
        <li><b>One subtask on its own</b>: in a subtask's task window, the baseline row of “Schedule (Gantt)” has two date boxes, “Planned start” and “Planned due”, that you can fill in directly. You can also press <b>Set baseline / Reset baseline</b> to store this item's current dates as its planned dates, or <b>Clear</b>. Only this subtask changes; the card and the other subtasks stay as they are. The planned start cannot be after the planned due date. Every change is written to the activity log. Only people who can edit the card see these controls.</li>
        <li><b>In the Gantt detail panel</b>: select a row and the panel's “Baseline” does the same: a subtask has the “Planned start” and “Planned due” date boxes, set / reset and clear; a card has “Set baseline / Reset baseline” (the card and all its subtasks together) and “Clear”.</li>
      </ul>` },
      { h: 'Reminder', b: 'The Reminder row under Properties (shared with the repeat, e.g. “1 day before · Every Monday”). None, at due time, 15 minutes, 1 hour, 1 day (default), 2 days or 1 week before; picking one saves it. Disabled without a due date. All-day cards count back from 09:00 that day. It appears under 🔔 and, if you allow it, as a desktop notification (asked the first time you set a reminder).' },
      { h: 'Repeat', b: `<ul>
        <li>Choices: No repeat, Daily, Every weekday (Mon–Fri), Weekly, Monthly, Yearly.</li>
        <li><b>Every N days / weeks / months / years</b>: shown for daily, weekly, monthly and yearly, 1–365.</li>
        <li><b>Weekday buttons</b> (Sun–Sat): shown for weekly, several allowed; none picked = the due date's weekday.</li>
        <li>Monthly follows the due date's day of the month (e.g. the 15th).</li>
        <li>The hint below spells out the rule and the next date; without a due date it warns “⚠ Repeating needs a due date” and nothing is saved.</li>
        <li>At the due time (18:00 for all-day cards) a dialog asks “Close and schedule the next one” or “Ask again in 1 hour”; dragging to Complete also schedules the next. Subtasks and attachments are copied to the next card, statuses reset and dates moved on.</li>
      </ul>` },
      { h: 'Dates hint and created info', b: 'With the Dates row open, a live line reads “Start: … · Due: … (end of day) · Reminder: …”; the last line of the left column is “Created by … (date) · completed (date) · collaborators: …”.' },
      { h: 'Subtasks and comments', b: 'For an existing card the right of the Content tab holds the subtasks (counts and filters on top, a list level by level below, and a click on a row changes it in place); the Comments tab is only for the card as a whole, comments on a subtask stay with that subtask, and the number on the tab is the comment count. See “Subtasks (in the editor)” and “Comments, replies and @”.' },
      { h: 'Buttons in the title bar and at the bottom', b: `<ul>
        <li>Title bar: <b>Open in task window</b> (saves first, then opens the task window), <b>⋯</b> (⛔ Mark as blocked…, AI suggestions<span data-jarvis>, Jarvis</span>, Copy link) and <b>×</b> to close. On the right of the next line: <b>Copy link</b>, see “Sharing a link to a card”.</li>
        <li>Bottom: <b>Delete</b> (red): only the creator or an admin who can edit all cards; subtasks, comments, time and files go too. It opens a confirmation where Cancel has the focus (pressing <kbd>Enter</kbd> or <kbd>Esc</kbd> straight away does not delete), the red Delete is on the left and Cancel on the right; for a card with subtasks or a project you also have to type “Delete”. Deleting several cards in selection mode, or a subtask with lower levels, works the same way. Next to it: <b>Export Excel</b> (a progress report of this card with subtasks, comments and time) and <b>Daily report</b> (where it applies).</li>
        <li>To the right is the save status: “Each field saves as soon as it changes”, “Saving…”, “All changes saved automatically · time”, or “⚠ N fields not saved” when a save fails (with “Retry” when the server cannot be reached); then “Close”.</li>
        <li>A <b>new card</b> uses the same window with “Cancel” and “Create” at the bottom: after “Create” (or <kbd>Enter</kbd> in the title) the window stays open and each field then saves as it changes.</li>
      </ul>` },
      { h: 'Sharing a link to a card', b: `<ul>
        <li>Press <b>Copy link</b> and send it: whoever opens it (after signing in, if needed) goes straight to the card. The task window has the same button at the top, for the card or subtask you are looking at. On the earlier pages it is in the “⋯” menu.</li>
        <li>While a card is open, the browser shows the card\'s own address, so you can also copy it from there. A reload opens the same card again; the browser\'s Back closes the card and leaves the page behind it as it is.</li>
        <li>A link does not change who may see a card: somebody who could not see it before only gets a message. To let them see it, assign it to them or @ them in it.</li>
        <li>The standalone edition copies the address on the server, so it has to be linked to one; a card that was just added opens for others once it has been synced.</li>
      </ul>` },
      { h: 'Keyboard and closing', b: '<kbd>Enter</kbd> saves the title (creates a new card). <kbd>Esc</kbd> first drops the field being edited or closes a menu; pressed again it closes the window. <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> no longer saves the whole card: it finishes the description and sends a comment or reply. Closing (×, “Close”, <kbd>Esc</kbd>, a click outside) first finishes the saves on their way; if a field could not be saved, or a comment, reply or time entry is not sent, it asks “Something is not saved or sent yet. Close anyway?” (Cancel is the default). While another dialog or menu is open over it (<span data-jarvis>Jarvis, </span>AI suggestions, daily report, the @ list, a “!” note), keys act on the one on top only. <kbd>Tab</kbd>/<kbd>Shift</kbd>+<kbd>Tab</kbd> stay inside the window, and closing returns the focus to where it was or to the card on the board; an <kbd>Enter</kbd> or <kbd>Esc</kbd> that picks an IME candidate never saves, sends or closes. Opening another card’s or subtask’s link while the card editor or task window is open first saves and closes the current one (it asks if something is not saved or sent), so a second window never opens on top.' },
      { h: 'Checks on each field', b: 'A start after the due date, a milestone or a repeat without a due date, or a change the server refuses (no permission, for example) outlines the field in red with the reason below and is not saved; fix it and it saves, or press <kbd>Esc</kbd> for the previous value. When someone else just changed the same field it says “Someone just changed “field” to …”: “Use mine” saves your value, “Use theirs” takes theirs. When the server cannot be reached your change is kept; press “Retry”. Complete or Canceled also changes the subtasks still open, and asks once.' },
      { h: 'Summary cards: automatic status', b: `Once a card has subtasks it is a summary task, recalculated whenever subtasks or collaborators change: <ul>
        <li>All subtasks done and all collaborators ticked → Complete; subtasks done but a collaborator not ticked → Pending.</li>
        <li>Everything unfinished in Planning → Planning; nothing started (Planning or New) → New; otherwise On going > Pending > On hold (canceled ones ignored).</li>
        <li>You can still set the status or drag the card; it holds until the next subtask change.</li>
        <li>When you set Complete or Canceled (or drag the card there, or press “Close”), every subtask still open, at every level, gets the same status and running timers stop; those already complete or canceled stay as they are. Reopening the card later does not reopen them: do that yourself; the activity log shows what they were.</li>
        <li>With subtasks, the card's start and due dates come from them.</li>
      </ul>` },
      { h: 'Read-only and history', b: `<ul>
        <li>Title “View card” and “🔒 Read-only: you can view and comment on this card, but not change it”: the fields show as text and do not open, but you can comment, reply and open files (e.g. read-only admins, or someone assigned a subtask looking at the main card).</li>
        <li>Title “History case”: the card was closed longer ago than the set time (default 72 hours), with the closing date shown; nobody can change it or comment, but threads and files still open.</li>
      </ul>` },
    ],
  },
  {
    id: 'subtasks', icon: 'layout', title: 'Subtasks (in the editor)',
    intro: 'The right of the editor\'s Content tab holds the subtasks: counts and filters on top, a list level by level below it, and a click on a row opens its fields in place; each field saves as soon as it changes. Levels count from the card: the card is L1, its first-level subtasks (main items) L2, then L3, L4 … with no limit. Description, files, schedule and reminders are changed in the task window.',
    items: [
      { h: 'Heading and adding', b: `<ul>
        <li>“Subtasks N main · M in all”: the first level and all levels (canceled ones not counted).</li>
        <li><b>Expand all / Collapse all</b>: opens or closes every item that has items below it (the “Fold completed main items” choice stays as it is).</li>
        <li><b>+ New subtask</b> (people who can edit the card): type a name and press <kbd>Enter</kbd> to add a first-level subtask; the box stays for the next one, <kbd>Esc</kbd> cancels.</li>
        <li>In an open row, “+ New item under X” adds an item under that one: type a name and press <kbd>Enter</kbd>.</li>
        <li>“Make it a subtask” on a top-level comment in the Comments tab also makes a first-level subtask (the comment becomes its description).</li>
      </ul>` },
      { h: 'The four tiles and the status bar', b: `<ul>
        <li><b>Done</b>: done / all (every level, canceled ones not counted) and the percentage; “Main items x / y” below counts the first level only.</li>
        <li><b>Overdue</b>: the number of overdue items, with the longest overdue one below; click the tile to see only the overdue items (with the items above them), click again for all. An item overdue only because an item below it is late is not counted twice.</li>
        <li><b>Time</b>: logged / estimated over all levels. <b>Period</b>: earliest start → latest due, with “N days left” or “N days past”.</li>
        <li>The status bar: one part per status (board colors), with the number of canceled items next to it.</li>
      </ul>` },
      { h: 'Filters and folding', b: `<ul>
        <li><b>All / Open / Overdue / Mine</b>, each with the number of items that match; “Mine” only shows where people can be looked up. A filter also shows the items above each match, so you can see where it sits.</li>
        <li><b>Fold completed main items</b>: complete or canceled first-level items show as one line, their items below folded and marked “+N”; ▸ opens one of them. Your choice is kept on your account.</li>
      </ul>` },
      { h: 'Each row', b: `<ul>
        <li>Grip, ▸ / ▾ (show or hide the items below), number (A1, A1-1, A1-1.1 …, see “Card numbering”), status, name, 🚩 high priority, “N days overdue”, the assignee's avatar (where people can be looked up), due date, items below done (e.g. 1/3). Phones leave out the avatar, due date and done count.</li>
        <li><b>Click a row</b> (or press <kbd>Enter</kbd> on its name) to open its fields in place; click again or press <kbd>Esc</kbd> to close it. One row is open at a time.</li>
        <li><b>Order</b> (people who can edit, with the “All” filter): drag the grip, or press <kbd>Alt</kbd>+<kbd>↑</kbd>/<kbd>↓</kbd> on the name. Every level can be ordered, within its own level; the order also sets the order and numbers in the Excel report and the Gantt.</li>
      </ul>` },
      { h: 'An open row: fields', b: `<ul>
        <li><b>Name</b>: click the name of an open row to rename it; <kbd>Enter</kbd> or leaving the box saves, <kbd>Esc</kbd> puts it back; an empty name is put back.</li>
        <li><b>Status</b>: Planning, New, On going, Pending, On hold, Complete, Canceled (subtasks have no Recurring or Overdue); with Complete or Canceled, everything still open below changes too (you are told how many first); for Planning and On hold you are asked whether what is below changes too; an item under something canceled can only be reopened after what is above it.</li>
        <li><b>Assignee</b> (where people can be looked up): avatar and name; “Assign / Reassign” takes a name or account (<kbd>Esc</kbd> cancels), × unassigns. The new assignee is notified.</li>
        <li><b>Estimate (hours)</b>: 0–1000, halves allowed; empty = no estimate.</li>
        <li><b>Start / Due</b>: pick a date; an existing time of day is kept (change it in the task window). With items below, they show as text marked “from the lower items”.</li>
        <li>Only the field you changed is saved: if someone just changed the same field you are asked “Use mine / Use theirs”; a refused change shows the reason below (<kbd>Esc</kbd> or “Discard this change” puts it back); without a connection there is “Retry”.</li>
      </ul>` },
      { h: 'An open row: time', b: `<ul>
        <li>“Logged / estimate”, red when over the estimate; “… timing” when someone else is timing it.</li>
        <li><b>▶ Timer</b>: shows the running time (h:mm:ss); <b>■ Stop</b> asks right away “Timer stopped: …. What did you do in this time?” — correct the hours, minutes and date and Save, or Skip. Closed subtasks cannot be timed; reassigning or closing stops a running timer.</li>
        <li>Logging time by hand and changing or deleting entries are in the task window. A completed subtask shows “Completed (date and time)”.</li>
      </ul>` },
      { h: 'An open row: comments and more', b: `<ul>
        <li>The subtask's own comments (edit and delete your own), and one line to write a new one: <kbd>Enter</kbd> sends, <kbd>Shift</kbd>+<kbd>Enter</kbd> starts a new line, and <kbd>Enter</kbd> while an input method is choosing characters does not send.</li>
        <li><b>⋯</b>: “Open in task window →”, “Turn into a card” (people who can edit the card; see “Turning a subtask into a card” below), “Move under another item…” (see “Moving a subtask” below), “Back to a plain comment” (first level with nothing below; asks first, time logs are kept), “Delete” (with everything below, its time and replies; cannot be undone): it opens a confirmation that lists what goes with it (the subtasks below at every level, logged time, comments and files); Cancel has the focus (pressing <kbd>Enter</kbd> or <kbd>Esc</kbd> straight away does not delete), and when there are subtasks below you also have to type “Delete”. Afterwards the focus is on the next item at the same level (else the one before, or the one above).</li>
        <li>The last line, “Description, files, schedule and reminders are in the task window” with “Open in task window →”, opens the task window with every level down to this item open.</li>
      </ul>` },
      { h: 'Moving a subtask', b: `<ul>
        <li>Open a row and choose <b>⋯ › Move under another item…</b> (in the task window: “More ⋯ › Move under another item…”). It lists “Top level” and every item of this card with its number; the item itself and what is below it are left out, and its current place is ticked. <kbd>↑</kbd> / <kbd>↓</kbd> choose, <kbd>Enter</kbd> moves, <kbd>Esc</kbd> closes the list.</li>
        <li>Everything below it, its time, comments and files go along; it is placed last in its new place and its number follows (A1-2 moved under B becomes B1). The old and the new parent work out their status and dates again.</li>
        <li>Moving a dated item that is not canceled under an item that has its own dates, where nothing below that item counts for its dates yet (no items, or only canceled or undated ones), asks first: “X's dates will be worked out from the items below” — from then on its start and due follow the items below it.</li>
        <li>Changes made on a portable copy are checked against the same rights when they sync; dates and statuses worked out from the items below are worked out again by the server.</li>
        <li>Only within the same card. People who can edit the card can move to any place; a subtask's assignee only within the branch they look after (both the old and the new parent), and the top level needs edit rights on the card. The activity log records “moved subtask … from X to Y”.</li>
      </ul>` },
      { h: 'Turning a subtask into a card', b: `<ul>
        <li>When a subtask grows too big, open its row and choose <b>⋯ › Turn into a card</b> (in the task window: “More ⋯ › Turn into a card”) to make it, with everything below it, a new card. Only people who can edit the card see this option; closed cases cannot be converted.</li>
        <li>It asks first and says what goes along: how many items below, time, files and comments. After “Turn into a card”:</li>
        <li>The new card takes the subtask's title, status, priority, start / due, reminder, milestone, predecessors, actual start, shared window and baseline; its description is the subtask's (left empty when it equals the name); you are its owner and the subtask's assignee is its assignee; it is in the same project as the old card (when the old card is a project, in that project).</li>
        <li>The items directly below it become the new card's top-level subtasks, the deeper levels keep their structure, and numbering starts again from A, B …; their time, files and comments go along. The subtask's own comments become the new card's comments and its own files the new card's files.</li>
        <li>Cards have no time of their own: if time was logged on the subtask itself, the new card gets a subtask with the same name, status, assignee and estimate holding that time (the confirmation says so). Without time of its own, the subtask's own estimate is not kept (cards have no estimate).</li>
        <li>Predecessor links that pointed to the subtask now point to the new card. The old card and the items above work out their status and dates again, and both cards update on the board at once. Each card's activity log gets a row that links to the other. This cannot be undone; standalone copies can do it too and match the server after syncing.</li>
        <li>Afterwards the new card opens (its editor when you started in the card editor, its task window when you started in the task window) with the note “Turned into card #number”.</li>
      </ul>` },
      { h: 'Read-only and closed cases', b: 'Fields you cannot change show as text, not as greyed-out boxes: read-only people see every value and can still comment on subtasks; closed cases can only be viewed and have no comment box.' },
      { h: 'Who can change subtasks', b: `<ul>
        <li>People who can edit the card: add, change, assign, reorder and delete at any level.</li>
        <li>A subtask's assignee: everything on their subtask except assigning it (its status and time included), plus adding, changing, assigning, logging time and deleting below it — a higher assignee manages the whole branch.</li>
        <li>People assigned a subtask can see the main card (read-only + comments); 🔔 reminds them of their subtasks' due and overdue dates.</li>
      </ul>` },
    ],
  },
  {
    id: 'navigator', icon: 'layout', title: 'Task window',
    intro: 'One window for all of a card\'s subtasks: the two columns on the left are the level above and this level, the right side is the chosen item. Each field saves when you change it; there is no Save button.',
    items: [
      { h: 'Opening it', b: '“Subtasks x/y ⧉” on a card (opens the whole card), “Open in task window” in the editor\'s header, “Open in task window →” on a subtask row, or a row in the project page list. “Copy link” at the top copies the address of the card or subtask you are looking at (…/#/card/card number/s/subtask number, which is also what the browser shows now); opened by a colleague, it shows the board with the task window on that subtask. If the card was deleted or they cannot see it, a message says so; if only the subtask was deleted, the whole card is shown.' },
      { h: 'Top', b: '“Location” (card › A › A1 …): click any part to go back; “Search”: type a number or name (e.g. A1-1) and press <kbd>Enter</kbd> to jump there; then the save status (Saved HH:MM, or what was not saved with a retry), “Full edit” opens the card editor, × closes.' },
      { h: 'The two columns on the left', b: `<ul>
        <li>First column: the items of the level above (on top, the card or that level's item with done count, overdue count and dates). Hidden on narrower screens.</li>
        <li>Second column: the items of this level, with “+ Add a subtask to …, press Enter” below.</li>
        <li>Each row: status color, number, name, (team mode) assignee; done / total of everything below (canceled not counted) when it has items below, else the due date; red when it or anything below is overdue; › means there are items below.</li>
      </ul>` },
      { h: 'The right side: the chosen item', b: `<ul>
        <li>Top: number, <b>status</b> (click to choose; Complete or Canceled also changes everything still open below, and asks first), days overdue, “More ⋯” (copy link, turn into a card (it becomes a new card with everything below it; see “Turning a subtask into a card” under Subtasks), move under another item… (choose another item of this card or the top level; it moves with everything below it, its number follows and the window stays on it; see “Moving a subtask” under Subtasks), AI suggestions<span data-jarvis>, Jarvis</span>, back to a plain comment (top level with nothing below), delete (with everything below; it asks first and lists the subtasks below, time, comments and files that go too; with subtasks below you type “Delete”; afterwards the window shows the next item at the same level, else the one before, else the one above, or the card's overview at the top)).</li>
        <li><b>Name</b>: click to change it; <kbd>Enter</kbd> or leaving saves, <kbd>Esc</kbd> cancels.</li>
        <li>A row of fields: <b>assignee</b> (team mode), <b>start</b> / <b>due</b> (a date plus an optional time; worked out from below when it has items below), <b>priority</b>, <b>logged / estimate</b>.</li>
        <li><b>Subtasks below</b>: the list and “Add a subtask under …, press Enter”; click a row to go down a level.</li>
        <li><b>Description</b>: click to edit (with a toolbar); “Done”, <kbd>Ctrl</kbd>+<kbd>Enter</kbd> or clicking elsewhere saves it.</li>
        <li><b>Comments</b>: this item's comments, which can be edited or deleted; <kbd>Ctrl</kbd>+<kbd>Enter</kbd> sends.</li>
        <li>At the side: <b>time</b> (logged / estimate, the total with the levels below, ▶ timer / ■ stop timer then asks what the time was for, + log, edit or delete each entry), <b>schedule (Gantt)</b> (milestone, predecessors, shared window, actual start, baseline; a predecessor can be clicked to go there), <b>reminder and attachments</b> (how long before the due date to remind you, not available without a due date, with the due and reminder times written below; the first time, the browser asks whether to allow desktop notifications. “+ Attach file”, or paste (<kbd>Ctrl</kbd>+<kbd>V</kbd>) or drop files anywhere on the window: they attach to the chosen subtask and are saved at once; × removes one).</li>
        <li>With no subtask chosen, the right side is the whole card: its fields (changed in “Full edit”), its subtasks, description and card comments; “More ⋯” has the card's link<span data-jarvis> and Jarvis</span>.</li>
      </ul>` },
      { h: 'Keys', b: 'Click the window first (not in a box): <kbd>↑</kbd> / <kbd>↓</kbd> same level, <kbd>←</kbd> up a level, <kbd>→</kbd> down a level, <kbd>/</kbd> search. <kbd>Esc</kbd> closes a menu, then clears the search, then cancels the field being edited, and finally closes the window; it asks first when something was not saved or sent.' },
      { h: 'Phones and narrow screens', b: 'The window follows the screen\'s width and height. On a narrow screen only the right side shows: use “‹ Up a level” and the list of subtasks below to move; the scroll position goes back to the top when you move to another item and stays otherwise.' },
      { h: 'Read-only and history cases', b: 'Fields you cannot change are shown as text with “Read-only” at the top; you can still browse, search and comment. A history case can only be browsed and searched.' },
    ],
  },
  {
    id: 'comments', icon: 'message', title: 'Comments, replies and @',
    intro: 'Every card and every subtask can have comments and replies.',
    items: [
      { h: 'The comment box', b: `<ul>
        <li>Type and press “Send” or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd>. Files alone, without text, can be sent too.</li>
        <li>📎, paste, or drop files on the comments: they show above the box (× to drop one) and can be sent once uploaded.</li>
      </ul>` },
      { h: 'Formatting and links', b: `<ul>
        <li>The boxes for descriptions, comments, replies and subtask descriptions are text editors with a toolbar: <b>B</b> bold, <i>I</i> italic, S strikethrough, bulleted list, numbered list, 🔗 link, remove link. Typing works too: <code>- </code> starts a bulleted list, <code>1. </code> a numbered one, <code>**text**</code> is bold.</li>
        <li><kbd>Enter</kbd> starts a new paragraph, <kbd>Shift</kbd>+<kbd>Enter</kbd> breaks the line; <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> sends a comment or reply and saves a comment being edited; in a description it is “Done”.</li>
        <li><b>Addresses become links</b>: type or paste <code>https://…</code>, <code>www.…</code> or an e-mail address and it becomes a clickable link after the space, shown exactly as typed.</li>
        <li><b>Named links</b>: select some text and press 🔗 (or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd>), enter the address, and the text becomes the link; with nothing selected, put a name (e.g. “Quotation”) in “Text to show”, or leave it empty to show the address. With the cursor on a link, 🔗 changes its address or name, or removes it. https:// may be left out; only http, https and e-mail are accepted.</li>
        <li>To open a link while editing: <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+click it; on cards and comments just click it (a new tab; hovering a named link shows its address).</li>
        <li>The text is stored as Markdown (a link as <code>[name](address)</code>, a mention as <code>@username</code>); Excel exports, daily reports, notifications<span data-jarvis> and Jarvis</span> read it without the formatting, addresses kept. Older descriptions and comments show as they were, and saving text nobody changed does not rewrite it.</li>
      </ul>` },
      { h: 'Replies', b: '“Reply” on a comment opens a reply box (<kbd>Ctrl</kbd>+<kbd>Enter</kbd> sends, <kbd>Esc</kbd> cancels). Replying to someone\'s reply @mentions them and notifies the whole thread.' },
      { h: 'Editing and deleting', b: 'Your own comments have “Edit” (shows “(edited)” afterwards; <kbd>Ctrl</kbd>+<kbd>Enter</kbd> saves, <kbd>Esc</kbd> cancels) and 🗑 delete: it asks in a confirmation first (Cancel has the focus; pressing <kbd>Enter</kbd> or <kbd>Esc</kbd> straight away does not delete), and a comment with replies goes with its replies; a subtask is deleted from its ⋯ › Delete in the tree or the task window.' },
      { h: '@ mentions', b: 'Type <code>@</code> for a list (yourself, then managers / reports / peers first; you can @ yourself); the person picked can see the card and is notified. With AD reachable you can also @ people who have never signed in. Mentions are always saved as <code>@username</code>: typing <code>@Full Name</code> without picking is changed to the username (left as typed when several people share the name; pick from the list then). A person picked is a name bubble in the box (hover for the username); Backspace / Delete removes the whole bubble, so one stray key cannot break or change the mention. Comments, descriptions and cards show mentions as name bubbles too.' },
      { h: 'Sort and fold buttons', b: '“🕒 Oldest first / Newest first” at the top right of the Comments tab sorts by time (subtasks are on the Content tab, not mixed into the comments). “Fold completed main items” above the subtasks on the Content tab: complete or canceled first-level subtasks show as one line with their items below folded (marked +N); ▸ opens one. Your choice is kept on your account.' },
      { h: 'When read-only', b: 'Read-only people can still comment, reply and attach files; read-only admins cannot change the card\'s files but can attach files to comments. Closed cases take no comments.' },
    ],
  },
  {
    id: 'gantt', icon: 'calendar', title: 'Gantt and scheduling',
    intro: 'The layout switch at the top right of the board has “Gantt” and “Board + Gantt” (board above, Gantt below).',
    items: [
      { h: 'Reading the Gantt (as in OpenProject)', b: '<b>On the left, a table</b>: number, type, name (tree: › opens, ⌄ closes, or “Expand all / Collapse all”), status, start date, finish date (red when late), duration, owner; “Columns” in the toolbar picks which columns to show and their order (drag ⋮⋮) (the name always; priority and done % are also available; “Select all”, “Reset to default”), kept with your account; drag the divider between the table and the time line to resize it — when it is too narrow the less important columns fold away first. <b>Types</b>: project (purple), summary (orange: it has items below, its period is worked out from them, the bar has bracket ends), task (blue), milestone (green diamond). <b>On the right, the time line</b>: year, month and week numbers (plus days at the day scale), today as a red dashed line; each bar shows its start date on the left and its finish date (red when late) and its name in italics on the right; finished bars are faded, canceled ones hatched; the thin line under a bar is the baseline, the small triangle above it the actual start, dashed arrows are predecessors (red = a schedule conflict).' },
      { h: 'Editing by dragging', b: 'Drag a bar to move its dates, or its ends to change start or due; changes are saved immediately. When later work depends on it, you are asked whether to shift it too. <b>Click</b> any row (name or bar) to open the details panel on the right, where you can <b>edit</b> the name, status, owner, start and finish dates, milestone and priority in place — each change saves at once; press Save description when the description is ready (until then it is still there when you look at another item and come back) (the same permissions as the card editor; an item with items below takes its status and dates from them, so those are not edited here). For predecessors, files, reminders and more, <b>double-click</b> or use “Open full editor” (a card opens the card editor, a subtask the task window on that item).' },
      { h: 'Scale and tools', b: 'Day / Week / Month changes the scale; “Today” jumps back; “Hide undated” skips cards without any date; “Export” exports the cards on the Gantt (Excel Gantt or MS Project).' },
      { h: 'Linked with the board', b: 'On by default: only the cards the board currently shows are listed (whose cards, focus, tags and hide-complete all apply), and hovering a row highlights its card. Turn it off for an independent Gantt with its own search, “Only mine” and hide-complete.' },
      { h: 'Scheduling rules', b: 'Items with subtasks start and end exactly where their subtasks do; a project card spans the whole project.' },
    ],
  },
  {
    id: 'projects', icon: 'flag', title: 'Projects',
    intro: 'Set a card\'s type to “Project” to make it a project. “Projects” in the sidebar lists them all; click a project card to open its page.',
    items: [
      { h: 'Projects: list', b: 'Every project ordered by manager: completion, days behind baseline, next milestone, problem counts and a mini Gantt. People who can edit a project card can press the flag icon next to its schedule to adjust the baseline. Board and department admins can reorder with ▲▼ (the radar, alert list and reports use this order). Below it, “ops cards that look like projects” are suggested for conversion. With more than one project, use “Showing: all projects” to tick the ones to look at (search, or “Only this”); the “Windows & cross-project” tab follows the same pick, which is saved to your account. On a project page, the menu or ‹ › next to the title switches to another project and stays on the same tab.' },
      { h: 'Projects: people load', b: 'A person × week heat map: each cell totals the <b>estimated hours</b> of unfinished items due that week (across all projects and ops cards) and turns red above the limit (40 hours a week by default); items without an estimate count as 4 hours and are flagged. Click a cell to see which projects overlap.' },
      { h: 'Projects: windows and cross-project', b: 'Which work uses each shared window (outage, maintenance window, change freeze), and whether it exceeds the project capacity or falls in a freeze; plus “cross-project predecessors” that live in another project and are late.' },
      { h: 'Project page', b: `<ul>
        <li>At the top: completion, vs. baseline, next milestone and items with problems; plus how many items you have due today or overdue elsewhere. <b>Adjust baseline</b> under “vs. baseline” changes the project's own planned start / due dates (its subtasks stay as they are), sets the baseline of the project and all its subtasks to their current dates, or clears it (only people who can edit the project card see it).</li>
        <li><b>Gantt</b> (this project and the cards that belong to it), <b>project board</b> (work at every level by status; drag to change status. Overdue and Recurring everyday cards are in “On going”, canceled ones in “Complete”; put back in its own column, a card keeps its status), <b>list</b> (a running number: the project itself is 0, then 1, 2, 3 … down the list; titles carry the project's level prefix, see “Card numbering”. Click a row to open the task window, or the card editor for an ops card).</li>
        <li>Buttons: task window, edit project card, Excel report, <b>Delete project</b> (shown to its creator and managers; all its subtasks go too, cannot be undone), and this project\'s <b>notification settings</b>. A project card on the board opens this page, not the editor, so delete a project here.</li>
      </ul>` },
      { h: 'PMs and members', b: `<p>A PM is nobody's manager. There are two ways to set one, and both can be used at once:</p><ul>
          <li><b>PM of a project</b>: named under “PMs and members” below the title of the project page, for that project only. The account can stay a “User”; once a card is taken out, the PM no longer sees it.</li>
          <li><b>The account role “PM”</b>: set by an administrator under Accounts, with <b>what it sees</b> (some departments, or the whole company). For people who bring the work of several departments together: they see every card there, whether it is in a project or not.</li>
        </ul><table>
          <tr><th>Other people's cards</th><th>PM of a project</th><th>Account role “PM”</th></tr>
          <tr><td>View, comment, export</td><td>The cards in that project</td><td>Every card of those departments, general ones too</td></tr>
          <tr><td>Dates, milestone, predecessors, shared window, priority (cards and subtasks, also by dragging in the Gantt)</td><td>Yes, at once; the owner is notified and it is in the activity log</td><td>Yes, the same</td></tr>
          <tr><td>The project it belongs to</td><td>Only taking it out, and the owner is notified; the PM no longer sees it then and cannot put it back</td><td>Into a project, to another one, or out, without an invitation; the owner is notified, and so are the PMs of the project it leaves</td></tr>
          <tr><td>Add subtasks and assign them to people of this project</td><td>Yes; they are notified, and so is their manager unless they report to the PM</td><td>No, unless also PM of that project</td></tr>
          <tr><td>Title, description, status, hours, owners, baseline</td><td>No, the owner does that</td><td>No</td></tr>
          <tr><td>Delete</td><td>No (except subtasks the PM added)</td><td>No</td></tr>
        </table><ul>
          <li><b>The project card itself</b>: the PM of the project can edit it and adjust its baseline, but not delete the project; the account role “PM” can only change the schedule of other people's projects.</li>
          <li><b>Who names a PM</b>: the project's creator, department admins RW and board admins RW. There can be several, and with a start and end date somebody <b>stands in for a while</b> (both days count). Whoever creates a new project is its PM.</li>
          <li><b>Members</b> are invited by those people or by a PM. They see the project card (not other people's cards in it), can put their own cards in, and the PM can assign them work. The invitation goes to them and to their manager; clicking it lets them <b>choose the cards to put in</b>. The PM of a project cannot pull other people's cards into it (the account role “PM” can, for the cards it sees).</li>
          <li><b>Before a card goes into a project with a PM</b>, the page says which PMs will see it and can change its schedule.</li>
          <li><b>Projects from before</b> this feature have no PM yet. A creator who can see every card in the project anyway names one directly; when there are cards the creator cannot see, a board admin RW opens “Projects” and clicks “Review and confirm…” to decide which creators become PM; the list says how many more cards each would see. Projects left unticked stay without a PM; an administrator can still name one later.</li>
        </ul>` },
      { h: 'Weekly Review', b: `One page with a week of work, to go through person by person in a meeting and to send your own weekly report. You see the same cards as on the board.<ul>
        <li><b>Week</b>: on Monday and Tuesday it opens the previous week, on other days the current one; the arrows change the week. Past weeks show the status <b>as of the end of that week</b>, with “Now: …” if it has changed since.</li>
        <li><b>Changed this week</b>: the main changes only (status, dates, owners, blocked, hours…); changes that were undone and automatic updates are left out. Subtasks added to older cards are here too, marked “New”. <b>New this week</b>: cards created in the week. <b>Next week</b>: work that starts, is due or runs next week; unfinished work that moves on is marked “Carried over”.</li>
        <li><b>Planning</b>: what has the status “Planning”, in one line near the bottom, not counted as new or next week. It is there because somebody said so: new or old, with dates or without, from the week it was set until it gets another status. How to set it: “Task board → Setting a card you already have to Planning”. <b>On hold</b> is a line of its own: what would be listed as new or next week but is on hold. In both, what is overdue, blocked or repeatedly postponed is also under To discuss.</li>
        <li><b>Folded lines</b>: when 3 or more items of one card were completed (or canceled) they are one line telling how many per theme. <b>Next week has one line per card</b>, telling how many start and how many are due; unfolded, they are grouped by subtask. A single item is listed as it is; when more than 3 cards have just one item running through the week (or carried over), those are one line too, and carried-over work already listed above is not repeated. Click a line to unfold it, or use “Expand all”. The report mail is shortened the same way but still lists every overdue and blocked item; Excel keeps the full list.</li>
        <li><b>To discuss</b>: overdue, blocked, or due date moved back 2 times or more; always at the top. “To discuss only” shows just these.</li>
        <li><b>In the meeting</b>: “Done, next person” or the left and right arrow keys change the person; discussed people get a tick (kept with your account, only you see it; it starts over once you tick someone in another week). Click an item to see its latest comment and save the <b>meeting conclusion</b> as a comment on it. “Meeting mode” enlarges the text and hides the mail and download buttons and the radar.</li>
        <li><b>Send my weekly report</b>: “Prepare the whole mail” downloads a complete mail (.eml): open it and the recipients, CC, subject, content and the Excel attachment are all there; press Send in Outlook and it goes out from your own account. Choose “Always open files of this type” for it in the browser's download list and it opens by itself from then on. If the new Outlook shows it empty or read-only, update Outlook, or use “New mail, paste it” (mailto: opens a new mail and copies the content; drag the attachment in yourself), which is also the way on a phone. In To and CC, typing a name, account or address searches (accounts here, plus people and groups in AD / Entra); a choice becomes a tag, removed with ✕ or Backspace. For someone not in the list, type the whole address and press Enter, Space or a semicolon. Both are remembered; CC starts with your manager.</li>
        <li><b>Download Excel</b>: sheet 1 has the week's lists (changed, new, next week, planning, on hold), sheet 2 the work report of the same items.</li>
      </ul>` },
      { h: 'What counts as a problem', b: 'The radar, alert list, Projects, Excel and notifications all use the same set: <b>overdue</b>, <b>blocked</b>, <b>schedule conflict</b> (starts before a predecessor ends), <b>late cross-project predecessor</b>, <b>window conflict</b>, <b>overloaded person</b>.' },
      { h: 'Project notifications', b: 'At the top right of the project page: All / Only mine / Daily digest / Off (owners and PMs default to All, other participants to Only mine). Sent daily at the reminder time: behind baseline, late cross-project predecessors, window conflicts, milestones due within 3 days; each event is sent once.' },
    ],
  },
  {
    id: 'mine', icon: 'bell', title: 'My work, notifications and radar',
    items: [
      { h: 'My work', b: '“My work” in the sidebar: everything assigned to you across projects and ops cards, grouped into overdue, today, this week (within 7 days), later and no date, showing which project and level each comes from. Click one to open it.' },
      { h: '🔔 Reminders', b: 'The 🔔 in the header: assignments, @mentions, new comments, project notifications, and due, overdue and time-to-start reminders. Click one to open its card or project; “Mark all read” clears them.' },
      { h: 'Desktop notifications', b: 'The first time you are asked whether to allow browser notifications; once allowed, due times and reminders show a system notification (administrators can turn this off).' },
      { h: 'Overdue reminder', b: 'Every morning (09:30 by default) a dialog lists all overdue cards so you can close or open them right away.' },
      { h: 'Task radar', b: `<ul>
        <li>Floats in the bottom-right corner and can shrink to a small square (showing the overdue count). Nearer the center = more urgent: overdue → today → 3 days → 7 days → 30 days → later.</li>
        <li>Four quadrants: I high priority, II normal, III low, IV paused (Pending / On hold / Canceled).</li>
        <li>Only items that need attention are drawn: ops cards are diamonds, subtasks small dots; healthy ones are merged into “N OK” at the bottom left (click to show them).</li>
        <li>Each <b>project is a hexagon</b>: distance = next milestone, color = health, number = problems; click it for the <b>project radar</b>, where sectors are phases and clicking a blip opens it in the task window.</li>
        <li>The “Alerts” tab lists every problem, filterable by type or only mine.</li>
      </ul>` },
    ],
  },
  {
    id: 'history', icon: 'archive', title: 'History',
    items: [
      { h: 'What moves to History', b: 'A main card that has been Complete or Canceled longer than the configured time (72 hours by default; administrators can change it) leaves the board, Projects and radar and moves to “History”. Reopening (changing the status back) is only possible before that. Subtasks still open are completed or canceled with the card, so a history case has no unfinished work; cases closed before v26.13.0 were corrected at the upgrade, dated when the card was closed.' },
      { h: 'Using it', b: 'Two tabs, “Ops” and “Projects”; search titles, tags and people, filter by complete / canceled and closing year, and “Export Excel” the filtered results. Click an ops card to view it; click a project to open its page (Gantt, project board and list are all there).' },
      { h: 'View only', b: 'Nobody can change, comment on or delete a history case (the server refuses it, including changes synced from the portable edition). Attachments, time and comments are all kept and can be viewed and exported.' },
    ],
  },
  {
    id: 'ai', icon: 'sparkles', title: 'AI assistant',
    intro: '“AI assistant” in the sidebar and “AI suggestions” in the card editor. They appear once an administrator enables at least one usable service under “AI services”. Only work you can see is sent to the AI.',
    items: [
      { h: 'Scope', b: '“My work” (cards you lead or collaborate on, or with subtasks assigned to you), “Project” (one project with the cards that belong to it), or “Everything I can see”. The project page\'s “AI assistant” button opens it for that project.' },
      { h: 'Progress summary', b: 'Overall progress (share done, on schedule or not, the one thing to watch), where each main piece of work stands, risks and things to note.' },
      { h: 'What to do about blocked or overdue items', b: 'Each blocked or overdue item: likely causes, concrete steps, whether to move the due date or escalate — ordered by impact; then overall adjustments.' },
      { h: 'This week (done / not done)', b: 'What was finished and what was not this week (Monday to Sunday), with where the unfinished ones are stuck and when they should finish, plus notes for next week.' },
      { h: 'Suggested plan for next week', b: 'Next week\'s work <b>from highest to lowest priority</b> as a table (priority, number, item, owner, suggested time, reason), and what can wait. Overdue items, blockers of later work, milestones and high priority come first.' },
      { h: 'Lists to check against', b: 'Under every report are lists computed by the system (done this week, not done this week, overdue, blocked, candidates for next week) — not by the AI — to check its text against. The number tiles at the top are computed too.' },
      { h: 'Generate a project', b: `<ul>
        <li>Enter the name, start date, target finish (optional), how many levels, and the requirements and scope (equipment, quantities, windows, acceptance… the more specific the better), then “Generate project plan”.</li>
        <li>The AI plans main tasks, subtasks and a schedule, each with <b>suggested content</b>, an <b>execution flow</b> and the <b>screenshots to keep</b>. Click an item to read it; unticked items (and everything below) are not created; you can rename the project.</li>
        <li>“Create project” creates the project card and its subtasks (dates from the start date, sign-offs as milestones), each with its content, flow and screenshot list as its description, then opens the project page. Adjust owners and dates as usual afterwards.</li>
      </ul>` },
      { h: 'Follow-ups and more information', b: 'Under every AI answer (reports and “AI suggestions”) you can keep the conversation going: ask for details, or add what the AI didn\'t know (e.g. “point 2 is already done”, “the vendor slipped to 12/20, please re-plan”); the AI corrects itself, says what changed, and lists what it still needs you to decide. Each follow-up re-reads what you can see now, never anything you have no access to.' },
      { h: 'Hand to Jarvis as project actions', jarvis: true, b: '“Hand to Jarvis as project actions” under an AI answer: Jarvis turns the conversation into concrete changes (waiting for the owner\'s or a board manager\'s approval), items to track and questions to the people involved; a project report goes to that project\'s Jarvis, a “my work” or “everything” report to “My Jarvis”, which sorts it into projects. Jarvis changes nothing by itself.' },
      { h: '“AI suggestions” on cards and subtasks', b: 'In the card editor\'s header “⋯”, the task window\'s “More ⋯”, and next to “Done” while editing a description: suggested content (with a definition of done), an execution flow (risky steps with checks and how to roll back) and the screenshots to keep (which step, what to capture, what must be visible, a file name). “Add to description” appends it and opens the description for editing; “Done” or clicking elsewhere saves it.' },
      { h: 'Several models', b: 'With routing set to “parallel”, each AI service\'s answer has its own tab to compare; when generating a project each model\'s plan can be picked. With “fallback” you see the first service that answered and which ones were skipped. Every answer shows cloud or on-prem, model, time and tokens.' },
      { h: 'Note', b: 'AI output is for reference; check it before using it. It only knows what is in the system and general practice, and may get things wrong.' },
    ],
  },
  {
    id: 'aipm-my', jarvis: true, icon: 'message', title: 'My Jarvis (work secretary)',
    intro: '“My Jarvis” in the sidebar is everyone\'s work secretary and project manager, and the main way to work with the system: talk to it, paste screenshots or meeting notes, and it records, organizes, follows up and remembers, so you need not take notes or recall meetings. Boards and Gantt charts show those records.',
    items: [
      { h: 'Chat', b: `<ul>
        <li>Just say what happened: what you did, what you ran into, what is next, who you need; paste or drop screenshots (up to 6). Several things in one message is fine.</li>
        <li>Jarvis works out which item each part belongs to and lists them under “To record on these items”: change the item or text, tick and press “Record on items” to record them as <b>your</b> comments on those items (with the screenshots). When it cannot tell where something belongs, it asks you first.</li>
        <li>Changes it suggests (dates, status, owner, new work…) go to that project\'s Jarvis and wait for the project lead or a board administrator; things to chase go to that project\'s follow-ups.</li>
      </ul>` },
      { h: 'Ask about the past', b: 'For example “What did we decide with the vendor last week?” or “What problems has this switch had before?”: Jarvis answers from meeting minutes, comments and what you told it, citing sources (M = meeting, C = comment, P = what you said). It only searches cards you can already see, and says so when it finds nothing.' },
      { h: 'Daily check-in', b: 'At the daily patrol time (08:30 by default) everyone with work in the next 14 days gets a private message and notification: only their own items starting or due in the next 14 days, plus work under way, overdue or blocked — grouped as “deal with first (overdue, blocked) → today → under way → within 7 days → 8–14 days”, items of the same project / card together with the name written once, each with its date (weekday) and whether it starts or is due. Work starting later than 14 days and not under way is left out; beyond 30 items, see My work. Reply with what you did, what is next and what is blocking you; Jarvis records it on the items. Only to that person, only their items; administrators can turn it off.' },
      { h: 'Meetings', b: 'No recording: after a meeting paste the notes, transcript or key points under “Meetings” and press “Write the minutes”. Jarvis writes a summary, attendees, discussion, <b>decisions</b>, <b>action items</b> (owner, due date) and open questions. Action items become suggested new work for the project lead or a board administrator to approve; the writer records the related entries with one click. Minutes are visible to the writer and to people who can see every card involved.' },
      { h: 'Closure alignment', b: 'When an item is finished, Jarvis asks the person responsible (or, without one, the project lead or a board administrator) to align it under “Closure alignment”: check the description, completion criteria and screenshot or file records, write a closure summary (“Draft with Jarvis” writes a first draft), and press “Align” — the summary is kept as a comment on the item. Press “Skip” for one that needs no summary, or “Skip all” at the top. Items finished within 5 minutes of being created (such as finished items from an Excel import, or work written down afterwards) are not asked for. <b>Closing is never blocked</b>; items not yet aligned are flagged in the project\'s Jarvis under “What the system detects”.' },
      { h: 'Today\'s work', b: 'On the right: your items in progress, blocked and overdue first; click one to open its project\'s Jarvis.' },
    ],
  },
  {
    id: 'aipm', jarvis: true, icon: 'sparkles', title: 'Jarvis (AI project manager)',
    intro: 'Jarvis is each project\'s AI project manager, for every department (administration, management, PM, infrastructure, R&D, purchasing…): members just <b>paste screenshots and say a sentence or two</b>; Jarvis reads the whole project with that field\'s expertise, forecasts what is likely to happen, asks for what is missing and suggests notes, completion criteria, screenshot lists and follow-ups, so everyone can focus on their own work. An administrator turns on AI and Jarvis under “AI services”.',
    items: [
      { h: 'Where to open it', b: 'The “Jarvis” button on a project page, “⋯ › Jarvis” in the card editor\'s title bar and “More ⋯ › Jarvis” in the task window (that card or subtask is preselected; closed cases do not have it), Jarvis notifications in the bell, and “Jarvis to do” at the top of the AI assistant page. For a card that belongs to a project, Jarvis works on the whole project.' },
      { h: 'Chat: paste, then describe', b: `<ul>
        <li>Under “About”, pick the item the note is about (A, A1, A1-1, A1-1.1…).</li>
        <li>Paste (Ctrl+V) or drop screenshots, up to 6, or press “Screenshot”; write a sentence or two: what is done, what you ran into, what is next. Press “Send” or Ctrl+Enter.</li>
        <li>With “Also keep as a comment” (the default) the text and screenshots become a comment on that item, so the record stays where it belongs.</li>
        <li>Jarvis answers with <b>my understanding</b> (what it sees in the note and screenshots), its assessment and what to watch, and a <b>forecast and risks</b> (high / medium / low, marked as estimates).</li>
      </ul>` },
      { h: 'This system\'s version log', b: 'When a member\'s message mentions the version log (e.g. “changelog”, “release notes”, “版本紀錄”) or one of this system\'s version numbers (e.g. v26.4.2), or says “version” or “release” in a project whose items already name one of its versions, Jarvis reads this system\'s <b>built-in version log</b> (the copy installed with the program, the same in the portable edition; nothing is fetched from the network), starting after the newest version the project already records, to answer or to fill in what is missing; version numbers, dates and commits are written as the log has them, never guessed. When there is too much at once it lists a part, and asking again continues the list.' },
      { h: 'Who sees screenshots', b: 'Screenshots go only to AI services an administrator marked “can see images”, and by default only to <b>on-premises</b> ones; sending them to the cloud needs “Allow screenshots to be sent to cloud services”. Without such a service the screenshots are still kept in the comment and Jarvis works from the text (the header says “cannot see screenshots”).' },
      { h: 'Jarvis\'s questions', b: 'Jarvis asks only when the answer changes a decision and the data doesn\'t tell, with why it matters and options to click; the person who should answer (by default the item\'s owner) is notified. <b>No endless questions</b>: at most 2 when you talk to it and 1 at the daily patrol; none after you answer its questions or after a project change; at most 3 waiting per project and 2 per person; never again what it already asked (answered, skipped, or the same thing in other words), one item at most once in 7 days; missing fields (owner, dates, hours, description) are never asked as questions; questions unanswered for 7 days are set aside. <b>Answer several at once</b>: clicking an option (click again to unpick) or typing only fills the answer in and locks nothing; when ready, press “Send N answers to Jarvis together” below — each answer is kept as a comment on its item and Jarvis adjusts once with all of them. You can also answer only some; the rest stay. Only the person asked (or the project lead or a board administrator) can answer or skip; others see “waiting for … to answer”.' },
      { h: 'Notifications only for those concerned (no exceptions)', b: 'Jarvis notifies only the person a notice is for: a question only the person asked, “changes waiting for your approval” only the project\'s approvers — and only if that account can already see the card. In the Jarvis panel everyone sees only the messages and items about cards they can see.' },
      { h: 'Suggested changes (hard rule: approval required)', b: `<ul>
        <li>Jarvis <b>never changes anything by itself</b>. Added notes (completion criteria, screenshot lists, cautions), new work, dates, status, owner, priority and marking blocked are all listed under “Suggested changes (awaiting approval)”.</li>
        <li><b>The one exception: starting work on its start date</b> (can be turned off in admin; on by default). Checked every 10 minutes: work still “New” moves to “Ongoing” when its start has come, so nothing is left unstarted — a start <b>with a time</b> (e.g. 14:00) at that time (within 10 minutes), a start <b>date only</b> at that day\'s patrol time (08:30 by default). Starts missed within the last 7 days are caught up, and cards made later in the day too. It runs without an AI service as well. Each item is moved only once: undone, or set back to “New” by hand, it stays. Only New → Ongoing; an item with subtasks follows its subtasks and is not changed directly; projects themselves and closed work are left alone. Each one is listed under “Approved changes (can be undone)”, the people on it are notified, and “Undo” puts it back.</li>
        <li>Only the <b>project lead</b> (the project card\'s owner) or a <b>board administrator</b> (board administrator RW, or a department board administrator RW of the project\'s departments) can “Approve”, “Skip” or later “Undo”; others see “awaiting approval”. Approvers are notified of new suggestions.</li>
        <li>Jarvis never suggests or applies changes to items that are complete or canceled.</li>
        <li>Notes are added at the end of the description (marked 【Jarvis】 with the date, nothing overwritten) and cannot be undone once the description has been edited again. Approved changes run with the approver\'s permissions.</li>
      </ul>` },
      { h: 'Follow-ups', b: 'Things Jarvis thinks need chasing (a vendor reply, a change window, a check after go-live…), with a date. Press “Completed” when it is done, or “No need” when it is not needed; Jarvis also closes the ones that are done when it next reviews.' },
      { h: 'What the system detects', b: 'Computed by the system, not the AI: overdue, due soon but not started, blocked, milestones within 7 days, in progress with no update for 5+ days, no owner, no due date, no estimate, no description, done without any screenshot or file, and how far behind plan. Jarvis gets these as evidence too.' },
      { h: 'Jarvis reviews on its own', b: 'Without being asked: after a project changes (checked every 10 minutes, at most every 30 minutes per project, once changes have settled for 10 minutes) and at the daily patrol time (08:30 by default, set by the administrator) it reviews active projects, leaves suggestions for approval and questions, and notifies only those concerned. On-hold, finished, canceled and History projects are skipped. “Ask Jarvis to review” runs it any time.' },
      { h: 'Note', b: 'Jarvis only knows what is in the system and what you tell it, and marks guesses as estimates; important changes always need a person. Projects in History are read-only.' },
    ],
  },
  {
    id: 'export', icon: 'download', title: 'Export and import (Excel, MS Project)',
    items: [
      { h: 'Where to export', b: 'Board “Select / export” then “Export report”; “Export Excel” at the bottom of the card editor; “Excel report” on a project page; “Export” on the Gantt toolbar; “Export Excel” in History; “Export by person…” on the board.' },
      { h: 'Three formats', b: `<ul>
        <li><b>Progress report (Excel)</b>: a tree (cards A, B …, below them A1, A1-1, A1-1.1 … — see “Card numbering”; folded with Excel\'s ＋ / − on the left) with status, dates, % complete, milestone, predecessors, estimated / actual hours, latest progress and time details; plus “Projects”, “People load” and “Problems” sheets. Printing is set up (A4 landscape, repeated headers).</li>
        <li><b>Report + Gantt (Excel)</b>: adds a “Gantt” sheet with status-colored bars, milestones, today and baseline, printed on A3 landscape; scale auto, day, week or month.</li>
        <li><b>MS Project (XML)</b>: opens directly in Microsoft Project or ProjectLibre, keeping levels, predecessors and gaps, milestones, baseline and assignees.</li>
      </ul>` },
      { h: 'Export by person', b: 'Tick people or a whole department, optionally limit by status and ops / projects, and export every card they take part in; by default only their own subtasks are listed (cards they own or co-own are listed in full).' },
      { h: 'Daily report (company Excel template)', b: `<ul>
        <li>A system administrator first uploads the company daily report Excel (Daily Progress Report, Onsite Picture, HSEQ…) under Admin → <b>Report templates</b>. It is kept on the server only; a linked standalone copy fetches it the first time.</li>
        <li>The template is used only for cards or projects with its <b>tags</b> (<b>#CFXD</b> by default, changed on the Report templates page; a tagged project counts for its cards too); other cards show no “Daily report” button.</li>
        <li>Press “<b>Daily report</b>”: at the bottom of the card editor (this card or the whole project), at the top of a project page (the whole project), or in the board's selection mode (the selected cards). Choose the <b>scope</b> and <b>period</b> (or any date), then “Fill in again”.</li>
        <li>Filled in from the system: the header (project name, author, date, first time, project manager), the five construction sections, progress (start, end, delayed date, completion), note (the card description), onsite pictures (screenshots on the card and its comments; untick, caption and reorder them), HSEQ people and hours (from work logs) and the IT/SCADA team.</li>
        <li><b>The five sections</b>: make five subtasks “事前準備”, “現場準備”, “工作”, “問題” and “客戶” as headings on the card and put the work under them; anything not under a heading counts as Work, and blocked cards are listed under Issue. Name = subtask title, Date = start or due date, Author = assignee, Complete = done.</li>
        <li>What the system does not know (employer, project no., location, EHS manager, risk ticks, job titles, other HSEQ figures) is typed in the window; employer, project no., location, EHS manager, risk ticks and job titles are remembered for the project. Anything left blank can be filled in later in Excel.</li>
        <li>“Produce Excel” writes exactly the template, only its data cells: more than 5 section rows, 3 pictures or 3 team members add rows (section rows with their Complete check box); formatting, check boxes, comments and print settings stay as they are.</li>
      </ul>` },
      { h: 'Import report', b: `<ul>
        <li>“<b>Import Excel</b>” at the top of the board or Projects (or “Import report…” in selection mode) takes an exported Excel file: change status, dates, assignees, estimates, milestones (◆ / yes to set, no to clear; a row without a due date is not made a milestone, and the preview says why) and predecessors in Excel, or insert rows (empty system ID = new, its parent found from its number — the parent of A2-3 is A2; files with old 1.2.3 numbers import too).</li>
        <li>A preview shows each row as new, updated, unchanged or error, with the changes; click “Apply” to confirm.</li>
        <li>Empty cells never clear existing values; rows with errors are not imported. History cases cannot be changed by import.</li>
      </ul>` },
    ],
  },
  {
    id: 'dashboard', icon: 'grid', title: 'War room (public dashboard)',
    items: [
      { h: 'Opening it', b: 'Go to <code>/dashboard</code>; no sign-in needed, made for meeting-room and office screens. It only shows counts and progress, never card contents, and refreshes every 15 seconds.' },
      { h: 'What it shows', b: 'Counts per status with an 8-week trend, due-date spread, project progress (days late, problems, next milestone; names may be anonymized), a status bar per person per department, people load and system status lights.' },
      { h: 'Modes (URL parameters)', b: `<table>
        <tr><td><code>?rotate=1</code></td><td>Rotates the overview and each department (boss mode); <code>&amp;sec=30</code> seconds per page</td></tr>
        <tr><td><code>?dept=Network</code></td><td>One department only (department head mode)</td></tr>
        <tr><td><code>&amp;tv=1</code></td><td>Wall mode: larger text, no buttons or cursor</td></tr>
      </table>The top also switches between all work, ops only and a single project.` },
      { h: 'Clicking through', b: 'Click a status, department, person or project to filter; ↗ opens the same cards on the board (sign-in required, subject to your permissions).' },
    ],
  },
  {
    id: 'sync', icon: 'refresh', title: 'Windows portable and sync',
    intro: 'The Windows connected edition is still in development. The portable edition works offline and syncs both ways with your account once connected to the server.',
    items: [
      { h: 'Connecting', b: 'Click the sync badge in the header (“Standalone”) and enter the server URL and your AD credentials, or “Sign in in a browser instead (Microsoft account)” and confirm the code there. Guest accounts cannot connect.' },
      { h: 'Sync status', b: 'The badge shows “Synced”, “Syncing…”, “Offline · N to sync” or “N conflicts”. While the server is reachable, local changes go up within about a second and others\' changes come down at once; offline changes queue and are sent when the connection is back. “Sync now” forces it.' },
      { h: 'Conflicts', b: 'When both sides change the same field, the later one wins and both versions are kept; in the sync panel\'s “Conflicts”, choose “Use mine” or “Use theirs”. Changes to different fields are not conflicts.' },
      { h: 'Attachments', b: 'Files on cards and comments download one at a time in the background, so they never hold up the sync of cards and comments. Large files come in parts and resume where they stopped after a VPN drop instead of starting over; a failed file is retried later on its own (from 30 seconds, at most every 30 minutes). An attachment not downloaded yet is marked “not downloaded yet”: click it to see its place in the queue or the next retry, and “Download now” to fetch it first; it opens by itself once here. Progress and reasons for failures are under “Attachments” and in the sync log of the sync panel.' },
      { h: 'Download speed', b: '“Download speed” in the sync panel defaults to “Automatic”: no cap on the office LAN; up to 2 MB/s over a VPN or when the copy cannot tell, so it does not fill the VPN tunnel. The copy tells by itself: whether the network adapter it reaches the server through is a VPN adapter (FortiClient, GlobalProtect, AnyConnect, WireGuard …), and only a server at an internal address counts as the office LAN; when IT set network ranges in the admin pages, the server decides. Under the list it shows “Now: office LAN, no cap” or “Now: VPN, up to 2 MB/s”, and the sync log gets a line when the network changes. Uploads and downloads share one speed; a transfer cut midway halves it (down to 128 KB/s), and it steps back up as parts go through or after 5 minutes without a cut. You can also choose 1 MB/s, 512 KB/s or “No limit” by hand; a speed chosen by hand is never changed automatically.' },
      { h: 'For IT: downloads failing over SSL VPN', b: 'If attachment downloads break off and the VPN drops over FortiClient SSL VPN (FortiGate): on the FortiGate, check the VPN event log for the reason the tunnel went down, and the UTM logs of the SSL-VPN policy (whether antivirus, IPS or DLP cut the download); check the tunnel interface MTU and TCP MSS (too large causes fragmentation or loss), and whether DTLS is enabled or blocked on the way so the tunnel falls back to TLS. The sync log lists each attachment with its file name, size, bytes done and the reason (for example “The connection was cut”), to match against the firewall logs by time. To make “Automatic” tell the office LAN from the VPN exactly: in the admin pages, “HTTPS certificate” → “Standalone copies: office LAN / VPN ranges”, fill in the office LAN ranges and the SSL VPN address pool (the IP range in the FortiGate SSL-VPN settings; the default SSLVPN_TUNNEL_ADDR1 is 10.212.134.200-10.212.134.210); the server then decides by the address each copy comes from.' },
      { h: 'Updates', b: 'After connecting, the version is checked automatically; if it differs from the server, “Updating IPMS” appears and the page reloads after a few seconds, with your data untouched. If new components are needed you are asked to run the full installer.' },
      { h: 'Window', b: 'There is no black console window; closing the IPMS window ends the program after about 5 seconds.' },
    ],
  },
  {
    id: 'accounts', icon: 'users', title: 'Accounts',
    items: [
      { h: 'Roles', b: `<table>
        <tr><td>Board admin RW</td><td>Can see, change and assign every card</td></tr>
        <tr><td>Board admin RO</td><td>Can see every card; changes only their own, comments on others</td></tr>
        <tr><td>Department admin RW</td><td>Manages their departments\' cards + their own (assigns only within the department)</td></tr>
        <tr><td>Department admin RO</td><td>Sees their departments\' cards + their own; changes only their own, comments on others</td></tr>
        <tr><td>User</td><td>Cards they created, are assigned or are @mentioned on; can assign the cards they created to anyone</td></tr>
        <tr><td>PM</td><td>Every card of the chosen departments or of the whole company (in a project or not) + their own; on other people\'s cards only the dates, milestone, predecessors and priority, and which project they belong to; can comment. Nobody\'s manager (see “Projects → PMs and members”)</td></tr>
        <tr><td>PM or member of a project</td><td>Not an account role: named for each project. A PM sees the cards in that project and can change their schedule (see “Projects → PMs and members”)</td></tr>
        <tr><td>Guest</td><td>Only the public portal links, waiting for an administrator</td></tr>
        <tr><td>+ System admin</td><td>An extra identity any level except guest can be given: the admin console only (settings and queries), no extra board rights — e.g. “User + System admin” still sees just their own cards on the board</td></tr>
      </table>A card belongs to the departments of its creator and assignees (AD “department”). In Accounts, tick “+ System admin” next to an account\'s level; at least one AD account must keep system admin, and you cannot remove your own.` },
      { h: 'Managers and reports', b: 'With an org chart, a person\'s manager comes from it: members report to their department\'s head, and a head reports to the head of the department above; when a post is vacant, people go to the next head up, so the line never breaks. People not in the org chart get their manager from AD\'s “manager” attribute. Administrators can still set a person\'s manager by hand in Accounts (an exception). Across several levels, managers see all their reports\' cards (reports of reports included, marked “Report”) and, depending on the setting, can edit and assign to reports, or only view and comment. For a concurrent member, the head of that department is their manager too; an acting head counts as the head during their period.' },
      { h: 'Org chart', b: 'Admin console → Org chart: departments form a tree (company → division → department → section…, any depth), each with one head. Everything is drag and drop: drop a <b>department</b> on the upper part / middle / lower part of another to place it before / inside / after it, or on the dashed box at the bottom to make it top-level; drop a <b>person</b> on a department to move them, hold <kbd>Ctrl</kbd> while dropping to make them a concurrent member, drop on a department\'s <b>head slot</b> to make them its head, and drag them back to “Unassigned” to take them out. Click a department to rename it, set or change the head, make the post vacant, add an <b>acting head</b> (optionally for a period: they see and edit the whole department\'s cards then, and with no head they are the members\' manager), add <b>concurrent members</b>, or delete it (its departments and people move up one level). Every change is saved at once, everyone\'s manager and department are worked out again, and it is written to the audit log. People whose manager was set by hand in Accounts earlier are marked “Exception” and do not follow the chart; the page shows how many, and “Follow the org chart for all” reverts them at once. When a department is added or renamed, unplaced people whose AD department has that name go into it. To start, “Build from AD departments” brings in AD\'s departments and people to arrange; later, a new person signing in for the first time goes to the department with their AD department\'s name (people placed by hand are never changed by AD, and nothing is written back to AD). A department manager of a department also manages the departments below it.' },
      { h: 'Language and personal settings', b: '“EN / 中” in the header switches the language, saved to your account; other personal settings (favorites, layouts, view choices) are stored on the server too.' },
    ],
  },
  {
    id: 'admin', icon: 'settings', title: 'Admin console (administrators)',
    intro: 'Open /admin, or click the logo or the clock 5 times quickly; on the server it is also in the account menu. Only accounts with “System admin” (and the local admin) can enter. Every setting applies on save, with no need to sign in to the host, and every change is recorded in the audit log.',
    items: [
      { h: 'Two groups on the left', b: '<b>Portal</b>: content, home layout, quick links, icons, appearance and settings. <b>System settings</b> : status, AD sign-in, org chart, accounts, report templates, tutorial videos, audit log, backup & restore, HTTPS certificate, notifications, system info, versions. When the health check has failed items, a red bar at the top of every page links to “System status”.' },
      { h: 'Pages update by themselves', b: 'While a page of the console is open and another administrator, a scheduled job or a command on the host changes something, the page shows it within about a second; no reload is needed. <b>Fields you are filling in and have not saved are never overwritten</b>; the others take the new value. While you drag, nothing moves until you drop. A tab in the background pauses and catches up as soon as you return to it. Exceptions: “System info” and the current readings under “Notifications” are read once when the page is opened, and only the first page of the “Audit log” updates, so later pages do not jump while you read. New Vue pages only.' },
      { h: 'Content', b: 'Tree editor for public folders and links: drag to reorder or into folders; name, URL, description, icon, color, open in new tab, enabled, and <b>visibility</b> (everyone, or chosen departments / people; a folder\'s limit applies to everything inside).' },
      { h: 'Home layout, quick links, icons', b: 'Add, order and configure Home sections; grouped quick links; upload icons, rename them (references update automatically) and see how often they are used.' },
      { h: 'Appearance and settings', b: 'Site name, default language, theme and accent color, background, clock style, feature switches, and board settings: due-soon days, <b>how long after closing a card moves to History</b>, manager rights, workload thresholds, people load limits, shared windows, tag colors, what the war room shows.<br>“Use the new Vue pages” is a trial of new versions of every page and window of the portal, its menu and top bar, the sign-in page, the war room and the whole administration, with the same content and functions; if one has a problem, turn it off to go back to the previous version. Linked standalone copies follow.' },
      { h: 'System status', b: `<ul>
        <li><b>Health check</b>: grouped by storage / hardware / system / services / settings / background work / version; every item is OK, warning or failed with its value, and anything not OK has “→ how to fix” below it. Top right: when it ran and the counts.</li>
        <li><b>Check now</b>: runs everything again (including AD, Entra and database integrity); it also runs every hour.</li>
        <li><b>Recent maintenance</b>: recent backups (with their database / attachment check), certificate or port changes, upgrades.</li>
        <li><b>Decided at install time (read only)</b>: version, program / data / icon / backup locations, ports and server name.</li>
      </ul>` },
      { h: 'AD sign-in', b: 'AD / LDAP connection (server, base DN, service account, domain, group filter, advanced attributes and TLS — test before saving), Microsoft Entra ID sign-in, and sign-in security (idle sign-out, longest session, lockout).' },
      { h: 'Accounts', b: 'AD accounts appear here after their first sign-in, as guests; give them a level (user or above), set managed departments (for a “PM”, what it sees: departments or the whole company) and managers, or disable accounts. “+ System admin” next to the level adds admin-console rights (not for guests): settings and queries only, the board still follows the level. At least one AD account must keep system admin, and you cannot remove your own or disable yourself.' },
      { h: 'AD directory list: enabling several people at once', b: '“AD directory list” at the top of Accounts: read the people in AD into a list and enable whom you need, without waiting for them to sign in first. <b>Reading</b>: press “Read people from AD”; without an AD service account you enter your own AD account and password (used once, not stored). Then choose by department who goes on the list and save it; the next reading remembers the choice. Accounts disabled in AD are left out. <b>Enabling</b>: find people by name, account, e-mail or department, tick them, choose the role and press “Enable”, up to 500 at a time. They have that role when they sign in with their AD account; they are not notified. People on the list are <b>not accounts</b>: they do not appear in the board\'s @ list, the org chart or among the guests waiting to be enabled, and anyone who signs in before being enabled is a guest as before. With a service account the list is updated once a day; without one, read it again yourself. On each reading, people disabled in AD or no longer found are marked, cannot be enabled, and leave the list after 30 days (accounts already enabled are not affected). AD is only read, never written.' },
      { h: 'Refreshing accounts from AD', b: 'Name, e-mail, department and manager are updated when the person signs in and, with an AD service account (or Microsoft Entra directory search), every account is also read again at the interval in “AD sign-in → Refresh from AD automatically” (every 15 minutes, every hour (default), every 6 hours, daily or off), and opening Accounts or Org chart refreshes first when the last read is over 15 minutes old. If your company uses OUs for departments (moving an account to another OU = a transfer), set “Department from” to “The OU the account is in”. After a reorganisation, press “Refresh from AD now” in Accounts or Org chart for it to apply at once. Without a service account there is no automatic refresh; the button then asks for your own AD account and password and reads AD once with your rights (the password is used only that once, never kept or logged). It only reads: nothing is written back to AD, and accounts AD no longer knows are only counted, never disabled. In the org chart, people placed by hand stay where they are; people placed from their AD department move to the department named like their new AD department, or stay put marked “AD: new department” when there is none — drag them to the right department or rename it.' },
      { h: 'Audit log', b: `<ul>
        <li>Records sign-ins / failed sign-ins / sign-outs, account permission changes, every system setting, backups (now, download, upload, delete, restore), HTTPS certificate and ports, appearance settings, portal content import / export and link changes, deleted cards, Excel report imports, demo data, standalone copies, upgrades. Each row has time, action, who, target, details and source IP; failed actions are shaded red.</li>
        <li><b>Search</b>: from / to (up to 366 days), action, who, target (contains), details (contain), failures only; quick ranges today / yesterday / last 7 / last 30 days / this month; rows grouped by day with clickable per-day counts; 100 per page with “← Newer / Older →”.</li>
        <li><b>Export CSV</b>: everything matching (opens in Excel); the export itself is recorded.</li>
        <li><b>Retention</b>: 180–3650 days (default 366), purged daily; rows cannot be changed or deleted on screen; restoring a backup keeps the audit rows newer than it.</li>
      </ul>` },
      { h: 'Tutorial videos (admin)', b: 'Upload a .zip, or .mp4 files with .vtt / .srt subtitle files of the same name (up to 500 MB at a time). The number at the start of a file name is the order, the rest is the title; a video with the same name replaces the old one and keeps its title, description, audience and place. Each video can be for everyone, for system administrators only, or for the server edition only. The videos are kept once in the backup folder (<code>videos/</code>), not again in every backup; a backup downloaded from the admin panel has them inside.' },
      { h: 'Backup & restore', b: 'Automatic backups (weekly full, incremental every few hours, retention days), full / incremental backup now, download, upload and restore; every backup checks that the database and attachments match. Also whole-site JSON export / import and demo data for testing.' },
      { h: 'HTTPS certificate', b: 'The current certificate (subject, issuer, names, expiry and days left), replace it by pasting or choosing files (pair and expiry checked first; rolled back if nginx refuses it), regenerate a self-signed one, and the HTTPS / HTTP ports and server name.' },
      { h: 'Notifications', b: 'Microsoft Teams channels: what each gets (card change digests, daily project events, system and hardware alerts, scheduled status reports), scope, thresholds and tests; “Send a status report now”.' },
      { h: 'AI services', b: `<ul>
        <li><b>Settings</b>: on/off; “Allow cloud services” (off = on-premises only, data stays inside); routing <b>fallback</b> (by priority, the next one on failure, budget or quota) or <b>parallel</b> (every usable service at once); timeout, max output, temperature, default system prompt.</li>
        <li><b>AI services</b>: add from a template — cloud (Claude, OpenAI, Gemini, Azure OpenAI, AWS Bedrock, Mistral, DeepSeek, xAI, OpenRouter, Groq, Together, subscriptions) or on-prem (Ollama, vLLM, LM Studio, llama.cpp, LocalAI, a company AI gateway). Each has a model, URL, key (stored encrypted), priority, billing and prices, a budget or token quota per period and extra parameters; the list shows calls and cost this period and why a service is unavailable, with an on/off switch.</li>
        <li><b>Test</b>: checks the connection with a fixed short sentence (no company data) and shows the reply, model and time.</li>
        <li><b>Playground</b>: type a question, pick services, choose fallback or parallel comparison; every model's answer, time, tokens and cost appear side by side.</li>
        <li><b>Recent calls</b>: service, model, purpose, result, tokens, cost and time of each call. Adding, changing, deleting and testing services is recorded in the audit log.</li>
      </ul>` },
      { h: 'System info', b: 'Read fresh each time: hardware (CPU, memory, disks), operating system (version, boot time, time zone and time sync), runtime and tools (program version, Python, SQLite, nginx, git…), file systems (which disk holds the program, data, attachments, icons and backups and how full it is), services, system packages and Python packages (checked against requirements.txt). “Download JSON” for problem reports or asset inventories.' },
      { h: 'Versions and upgrading', b: `<ul>
        <li>The running version vX.Y.Z and commit; counted from the first November commit (v1.0.0): X core architecture and major features, Y changes to existing features, Z fixes of bugs, vulnerabilities and faults.</li>
        <li><b>Upgrade</b>: lists the newer versions on GitHub that passed the automated tests, with what changed (changes still being tested or that failed cannot be installed; a note says so); “Upgrade to the latest” has the host's upgrade service do, as root, exactly what <code>tool-table.sh upgrade</code> does (backup → update → packages → restart → health check), with progress and the log on the page and a reload when done. The first time, upgrade once with the command on the host; after that the button works.</li>
        <li><b>All versions</b>: date, commit (links to GitHub), type and changes of every version, with the running one marked.</li>
      </ul>` },
      { h: 'API docs', b: '“API docs” at the bottom left of the console, or /docs: every API grouped by feature with descriptions, and you can try them out (running as yourself).' },
    ],
  },
];
