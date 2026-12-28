# Port Network Studio

**A browser-based network diagram studio — Visio-style editing with the network data and analysis built in.**

Live app: **https://zephyrsai.github.io/network-studio/**

Port Network Studio grew out of *Port — Network Architecture Studio v2*, a single-file HTML tool for drawing layered network architectures with precise, manually controlled connector paths. v3 keeps that model (pages → devices, connection points, zones, manual right-angle paths, line jumps, print-ready sheets — and it opens v1/v2 drawings unchanged) and turns it into a full network-diagramming application.

No installation, no account, no server: everything runs in the browser, and drawings never leave the machine unless you export or share them.

---

## Highlights

| Area | What you get |
|---|---|
| **Shapes** | 350+ built-in: 115 original vendor-neutral network/IT/OT/CCTV and access-control icons, 217 extended icons (Carbon, Tabler, Material Design), 17 rack-mount faceplates, racks, 14 parametric basic shapes. Four display styles: symbol, card, tile, circle. |
| **More shapes** | **Icons** tab searches **200,000+ open-source icons** online (Iconify: Carbon, Material, Fluent, Phosphor, Tabler, SVG Logos, Simple Icons…). **Import shapes** takes SVG files/folders, vendor icon **ZIPs** (Cisco, AWS, Azure, GCP, Fortinet, Hikvision… — use the packs you are licensed for), **draw.io libraries**, PNG/JPG, and `.portpack.json`. Imported SVGs are sanitised; single-colour icons become recolourable. **Add to shapes** keeps any shape, picture or selection from a drawing in **My shapes**, to drag out again in any drawing. |
| **Connectors** | Visio-style **dynamic connectors** that auto-route around devices and labels and re-route as you move things; links fan out cleanly from switches; **join lines** drawn in pieces into one link; manual right-angle / free / straight / curved paths with draggable sections and bends; line jumps (arc/gap); start/end markers; **link types** (1G, 10G, 40/100G, stack/LAG, WAN/MPLS, Internet, VPN, wireless, HA, management, serial, fieldbus, power, logical) with interface names at each end. Drag from a point or the **quick-connect arrows**, click an arrow to add a connected copy, drop a device onto a link to insert it inline. |
| **Containers** | Network **zones** (plain / header / tab / outline) that carry their members, with subnet, VLAN, gateway and security level. **Racks** with U numbering; rack equipment snaps into U slots, vertical 0U PDUs into the side panels and a fan tray onto the roof. |
| **Shape data** | Hostname, IP, management IP, VLAN, model, vendor, serial, OS, location, status, owner, power, PoE budget/draw, stream bitrate, retention, storage, unit price, notes + custom fields. **Data graphics**: colour devices by status / VLAN / category / any field, show fields under names, `{{field}}` text, status marks (planned = dashed, to remove = ✕). |
| **Network tools** | IP plan with subnet maths and next-free-IP, **auto-assign IPs** to a zone, IPv4 and IPv6 (one field takes both: `10.10.20.0/24, 2001:db8:20::/64`), **VLAN registry**, auto-numbering (`SW-{n:02}`), bulk data edit, generate interface points (`Gi1/0/1…48`). |
| **Analysis** | **Design check** in a side panel, by category — *connection integrity* (unattached lines, links drawn in pieces, dangling ends and the device they stop at, self-connections, reused ports, broken links), *labels & data* (free text that isn't attached to its device or link, empty `{{field}}` labels, duplicate names, hostnames, IPs, serial numbers and cable IDs, labels that disagree with the data), *readability* (overlapping labels or links, hidden or too-small text, links drawn through devices, content off the page) and *network design* (subnets, PoE, racks, utilisation). Click a finding to go to it, fix it in one click, or accept it as intentional; F8 steps through them, **single points of failure** (articulation points & bridges), **path trace** with alternative-route count, **camera stream traffic** with per-link utilisation, **PoE budget**, **CCTV storage sizing**, highlight-by-data filter. |
| **Reports** | Device inventory, cable schedule, BOM (with prices), IP plan, rack elevations, PoE budget, CCTV storage, VLAN table — download CSV, copy for Excel, or drop as an editable table on a page. |
| **CCTV calculator** | *Analyze ▸ Capacity ▸ CCTV calculator*: one line per kind of camera, from the drawing or planned. Resolution, frame rate, codec, scene and recorded hours give Mb/s per camera (an estimate, until you type the data sheet’s figure), terabytes for the days you keep, and how many disks with RAID, spare room and hot spares. *Apply* writes it to the cameras; Check then warns about a recorder that is too small. |
| **Quantity and cable length** | Give a shape a Quantity and it counts that many times in every figure, with a “×24” mark on the drawing. Give a link a Length and the cable schedule adds up metres per cable type; Check warns when copper runs over 100 m (55 m for 10G on Cat 6). Both come in from CSV, with units. |
| **What the figures count** | A name ending in “×24” counts as 24 devices when no Quantity is set (PoE, CCTV, BOM, VLANs, failure points). A single point of failure is measured by what loses the rest of the network. Devices marked *To remove* or *Spare*, and VPN tunnels drawn over an internet line, are not a second way. PoE follows copper, patch panels included. Cameras record to the nearest NVR; storage counts as a recorder when it has a retention or says so in its name. The next free IP looks at every page, management addresses and gateways. |
| **Import** | **draw.io** drawings (`.drawio`, or `.xml` holding a drawing; compressed files too): every page with its layers, groups, containers and swimlanes (zones), connectors with way points, arrowheads and labels, object data (fields), web and page links. Cisco and other network shapes become Port devices; the shapes of draw.io's own libraries are not in its files, so any other library shape shows as a labelled box. A drawing exported from Port to draw.io comes back whole, racks and legends included. **Visio** drawings (`.vsdx`, binary `.vsd`) as editable pages and stencils (`.vssx`, binary `.vss`) as shape packs, vendor EMF faceplates included. **CSV / NetBox exports** (devices + cables, auto-zones by site), **diagram-as-text**, **Cisco CDP / LLDP** `show … neighbors [detail]` output → auto-laid-out topology. |
| **Layout** | Auto-layout: top-down by tier, left-right, grid, hub-and-spoke, ring, organic — zone-aware (each zone laid out as a cluster). Fit page to drawing. |
| **Pages & print** | Multiple pages, **background pages** with border + title block (fields: doc, page, sheet n of m, date), layers (visible / locked / print), page hyperlinks for drill-down, print/PDF fit / actual size / **tiled** across sheets, presentation mode. |
| **Export** | **Visio `.vsdx`** (shapes, glued connectors, Shape Data, layers, hyperlinks; opens again in Port with its zones, devices and links), **AutoCAD `.dxf`** (*File ▸ Export page to AutoCAD*, or all pages as a ZIP: AutoCAD 2004 DXF in millimetres at 1:1 with layers, true colours, line weights, dashes, solid fills, text and arrowheads; repeated devices become blocks; pictures are left out), **draw.io**, SVG, PNG (2×/4×/transparent), copy page as image, PDF via print, native JSON (Visio, AutoCAD and draw.io files keep every layer; hidden ones are switched off in the file), share link (drawing compressed into the URL hash). |
| **Persistence** | Drawings auto-save to **IndexedDB** in your browser — including on GitHub Pages — with a **My drawings** manager (open / duplicate / download / delete, backup & restore all), optional **persistent storage** request, plus a quick localStorage recovery copy. **Version history** (*File ▸ Version history*) keeps earlier states of each drawing. Shape packs and your symbol library persist too. |
| **Workspace layout** | View ▸ Layout or the buttons at the right of the tab row: hide the title bar, collapse the ribbon (tabs pop it open as an overlay; double-click a tab or Ctrl+F1 to pin it), hide the shapes panel / inspector (Ctrl+Alt+←/→), hide the status bar, or **Focus mode** (Ctrl+.) for canvas-only editing. Choices are remembered; View ▸ Layout ▸ Reset layout (or opening the app with `?reset`) restores the default, and the app resets itself if a layout ever leaves the canvas without room. |
| **Review** | **Review mode** locks the layout (click selects, drag pans) while you **pin comments** to a device, a link, an area or a point, with replies and open / resolved / accepted status. A **checklist** for connectivity, labels, device data, readability and design shows the findings still open in each. **Changes since the previous review** (or the last issued revision) are listed and highlighted, and the **review report** puts comments, flagged errors and unresolved items in one HTML / PDF / CSV document with the pages and their pins. |
| **Productivity** | Ribbon UI, **universal search** in the title bar (Ctrl+K or `/`) — every command, setting, shape, page, device, IP and comment, showing where each tool lives in the ribbon, find & replace across text and data, format painter, smart guides, snapping, rulers, overview map (appears once you zoom in), explorer tree, dark mode, **AutoCAD-style zoom** from 2 % to 6400 % (close enough to read a single port: a mouse wheel zooms at the pointer, Shift+wheel scrolls, middle-button drag pans, a middle double-click shows the whole drawing), smooth trackpad pinch-zoom (Chrome, Edge, Firefox and Safari gestures), scrolling that stops just past the drawing, full keyboard shortcuts (press `?`). |

### Everything stays linked
The drawing is kept consistent automatically after every edit:

* **Page auto-size** — the page grows to the next sheet (A3 → A2 → A1 …, or a custom size beyond A0) when shapes go past its edge, shrinks back to the size you chose when they return, and shifts the drawing if something is dragged past the top/left edge. Switch it off per page.
* **Pinned blocks** — title blocks, legends and borders pin to a page corner or the margin frame and follow the page when it resizes. Background pages re-anchor to every sheet they sit behind, so one title block works for A3 and A1 sheets alike.
* **Legend generator** (Insert ▸ Legend or Data ▸ Legend): this page or the whole drawing; device types, link types, zones, colour-by values, planned/remove marks, counts; rows per column; pinned to any corner or free; update the selected legend or add one to every page. A pinned legend wraps so it never runs under the title block.
* **Legend** — generated from the page: device types (drawn as they actually appear, including colour-by-data), link types, colour-by values and optionally zones, with counts. Updates as you add or remove things.
* **Containers** — zones carry their members and grow when a member is pushed past an edge; racks carry their equipment and keep U positions when the rack height changes.
* **Connectors** — glued ends follow devices, auto-routes re-route around whatever moved, interface names follow port renames and re-attachment, and deleting a device removes its links (optional, like Visio).
* **Text & fields** — `{{fields}}` in labels, title blocks and tables update live from shape data and document properties.
* **Live design check** — the status bar shows the current error/warning count and opens the full list.
* **Dragging** auto-scrolls the view at the window edge.
* **Fit page to drawing** (Design ▸ Page, the inspector or the status bar): free size that hugs the drawing, or the smallest standard sheet; padding, rounding, border inset, orientation, room for the title block and legend — and an option to keep hugging as you edit. The page border and title block follow.
* **Older drawings** are upgraded on open: existing borders, field-driven title blocks and legends are recognised and pinned.

### Templates — start from one, or add them to the drawing you have
Enterprise campus (with rack elevations) · Data-centre leaf-spine · SD-WAN branches · CCTV / video surveillance · OT / SCADA Purdue model · Hybrid cloud · Small office.

* **Drag a template onto the page** from the left panel's **Templates** tab. A dashed footprint shows where it lands and how big it is.
* Open a card's **Pages & blocks** to drag just one page, or just one zone with everything inside it (e.g. the DMZ from the campus). **All pages as new pages** adds every page after the current one.
* **＋ Add…**, *Insert ▸ Template* or *File ▸ Add template to this drawing* opens the options:
  * what to add, and where: beside or below the drawing, the centre of the view, or a new page;
  * the legend, and whether to keep its layers;
  * a name prefix ("B2 – "), wrapping it in a zone, and grouping it.

  A live preview shows what will be added and what will change.
* **Merging is network-aware.** Layers merge by name, custom fields by key, and embedded shapes come along. Only the VLANs the copied items use are added. Clashing subnets move to the next free one in the same private block; nested subnets move with their parent, and device IPs and gateways follow. Devices whose address is already taken get the next free host address. Clashing hostnames get `-2`, and a name prefix also prefixes hostnames. The page grows to fit, the legend updates, and links re-route around what was there. One Ctrl+Z undoes it.
* **My templates:** save this page, the selection or the whole drawing as a template, from *Insert ▸ Save as template*, *File ▸ Save as template…*, the right-click menu or the Templates tab. You can rename, describe or duplicate one (✎), and download or import it as `.json`. To update one, open it (*Open* on its card), edit, then *Save as template* — it offers to replace that template. Templates live in this browser and are included in *File ▸ My drawings ▸ Back up all* and its restore. **My drawings** lists the other drawings saved in this browser, ready to drop in. Dropping a drawing file on the canvas asks whether to add it or open it.

---

### Racks
* **Add drawing devices to a rack.** Select devices on any page, then right-click ▸ *Add to rack…*. Each one becomes a proper rack unit (firewall, switch, router, server, storage, NVR, UPS…) with a height you choose. Units go into an existing rack or a new one (on a "Racks" page or beside the drawing), filled from the top or bottom, never overlapping. Linked units show the device's live name and data (`{{asset}}`, `{{asset.ip}}`), and the inventory's *Rack / U* column shows where each device is mounted.
* **Height in U.** Right-click a unit ▸ *Height* (1U–10U), or use the inspector. It keeps its top U if there's room, otherwise its bottom U, otherwise the nearest free run, and it never overlaps another unit. Or drag the top or bottom handle of a selected unit: the other edge stays and the height changes in whole U (red when it would hit another unit). Units snap to free U slots when dragged or dropped in.
* **Pictures lock into slots too.** Drag a Visio faceplate or any other picture (a stencil shape, an imported or kept shape, an image) onto a rack, on the page or from the palette: a slot shows with its U, and on release the shape locks in at the height its picture suggests. It shows its own picture, with a plate behind it when it doesn't fill the slot, and keeps its links and data. Vendor Visio masters give the true height (a 19 × 1.75 in switch is 1U). Press ⌘ / Ctrl while dragging to place a shape freely. A full or locked rack shows the slot in red and says why. Built-in icons of rack gear (firewall, switch, router, server…) become the matching rack unit; cameras, access points, phones and the like stay what they are. Away from a rack, a faceplate stays a normal shape you can resize.
* **Make rack equipment…** Right-click any shape, basic shapes included, or a shape in the palette, to choose its height and rack. *Remember this height for this shape* keeps the choice in this browser and in the drawing. Outside a rack it floats at rack size and locks in when dragged there. *Add to rack…* offers *Its own picture* too, so linked units can show the faceplate.
* **A picture fills its slot.** A unit made from a shape reaches both rails, with the empty margin inside the picture trimmed away. Drag its side handles to make it narrower, never past the rails; its middle and the rails catch the edge. Right-click ▸ *Picture in the slot* chooses *Fill end to end* or *Keep its proportions*. A square icon or a half-width box keeps its proportions unless you choose otherwise.
* **Change shape…** Right-click any device, shape or rack unit (or several) and pick another shape. It keeps its links, data and name. A unit in a rack stays in the same slot at the same height.
* **Back to a normal shape.** Right-click a unit made from a shape: it returns to its own type, size, colours, labels and ports, just right of the cabinet, with its links. *Show name on the faceplate* turns the name on or off; a name you typed shows on a light pill, a name that only repeats the picture's isn't drawn (nor exported).
* **Rear-mounted and half-width equipment.** Right-click a unit ▸ *Mounted at* ▸ *Rear*, or drag it onto the rack's rear view, to put it on the rear rails: a rear PDU or patch panel and a front switch can share a U. *Width* ▸ *Left half* or *Right half* puts two half-width units side by side in one U. The front view shows what sits behind it as a dashed outline, the top view draws rear units from the rear rail, and *Space & power* warns when a front and a rear unit are too deep to share the cabinet. The rack spreadsheet has the same places in its *Mount* column.
* **Move and lock to a U.** *Move to U…* refuses taken slots and names what's in the way. *Lock in this U* (or *Lock all equipment* on the rack) keeps units where they are when dragged; moving the rack still carries them.
* **Views.** Right-click a rack ▸ *Views*:
  * *Rear*: ports, fans and PSUs; shallow front-mounted panels are shown faded. Each unit has its own rear label — drag or edit it like the front one — and clicking a unit in the rear view selects it.
  * *Top*: plan of cabinet and rails, each unit's depth, the deepest unit and a warning if something is too deep.

  They sit side by side with the front view; whatever stands to the right of the rack moves along to make room.
* **Accessories:** cable managers (1U/2U), vented cable tray, shelf, drawer, KVM console, LCD monitor, KVM switch, patch and fibre panels, PDU, transfer switch (ATS), fan tray, blanking panels (1U/2U) and brush panel. Add them from the rack's right-click menu or inspector; they go in the next free U.
* **Vertical (0U) PDUs on the side panels.** Drag a *PDU 0U (vertical)* onto a rack: it hangs in the nearer side channel at full height and is named *PDU A* (left) or *PDU B* (right). The first one gives the rack 0U side channels; the cabinet widens outwards, so units, ports and links stay where they are. Right-click a PDU ▸ *Length* (full, ¾, ½ or any U), *Move to the other side* or *Move to U…*. Left and right are as seen from the front; the rear view mirrors them and the top view shows them at the rear corners. They take no U and count in *Space & power*.
* **Roof fan tray.** Drag a *Roof fan tray* onto the top of a rack: it sits on the roof (the rack grows upwards; the floor line stays) with 1–6 fans (right-click ▸ *Fans*). Turn the side channels or roof on and off from the rack's right-click ▸ *Cabinet* or the inspector.
* **Plan or update a rack in Excel.** Right-click a rack ▸ *Spreadsheet* ▸ *Export to Excel* (or *Data ▸ Rack to Excel*): one row per U, highest first, the 0U PDUs and the roof tray, with drop-down lists for the equipment and a Row ID that ties each row to its unit. Fill in free rows, swap or move units, change names, models or serial numbers, then drop the file back on the rack (or *Spreadsheet ▸ Import…*, *Data ▸ Rack from Excel*). A preview shows every addition, move and change — conflicts get a choice, units missing from the sheet are only removed if you tick it — and the import is one undo step. CSV works too; *Export to Excel* without a rack gives a blank rack to plan from scratch.
* **Space & power** (rack right-click or inspector) shows:
  * U used and free;
  * total draw in W, current at the supply voltage, and heat in BTU/h;
  * percentage of the power budget, and UPS capacity;
  * the deepest unit against usable depth.

  It also lists warnings. Devices without a *Power draw* use typical values, which are flagged. It can be inserted as a table.

### First-run tour
On the first visit, a short tour spotlights one area at a time (ribbon, shapes panel, page, inspector, status bar, layout buttons) and dims the rest. It has Back / Next (or ← →), and Skip at any time (or Esc). It shows once; replay it from *View ▸ Help ▸ Tour*. Areas hidden at the moment, such as the side panels on a phone, are left out.

### Ribbon, full screen, links and connection points
* **The ribbon always fits, with no scrolling.** When a tab's groups don't fit the window, they shrink from the right one step at a time: buttons stack three rows high, then big buttons turn small, then icons only (names in tooltips), and finally a group folds into one button that opens it as a popup.
* **Full screen** (button at the top right, *View ▸ Layout*, or Ctrl/⌘+Shift+F) makes the whole editor full screen: ribbon, panels and all. *Present* still shows just the drawing.
* **Move links.** Right-click a device ▸ *Move links to another device…* (or *Move the N selected links to…* after selecting some links). Tick the links, then choose an existing device, pick one on the page, or create a new device placed beside it. The other ends stay put, and interface names are kept if you want.
* **Arrange connection points.** Right-click ▸ *Connection points*, or the inspector's *Arrange points*: in a row along the top or bottom, in a column on the left or right, split between two opposite sides, evenly around the device, or evenly on the sides they're already on. Points keep their identity, so attached connectors follow.

### Selecting (Visio-style)
* **Click** picks the top-most shape. While you hover, an outline shows exactly what a click will select.
  * Unfilled shapes (revision clouds, frames) are picked on their outline, with a tolerance that stays the same at any zoom, so what's inside them stays clickable.
  * Connectors have the same fixed tolerance.
* **Shift- or Ctrl/⌘-click** adds and removes. Click a grouped shape once for the group, and again for just that member. **Alt-click** selects what's underneath (repeat to cycle). **Tab / Shift+Tab** step through shapes. On a Mac, ⌘ takes Ctrl's role, because Ctrl-click is the right-click there.
* **Window selection** (drag on empty space) takes only what is *fully* inside, whichever way you drag, and outlines it before you let go. Hold **Alt** for everything it touches. Groups count only when entirely inside.
* **Zones:**
  * Dragging inside a zone's empty area draws a window over its contents instead of moving the zone.
  * Clicking there selects the zone.
  * Drag the heading or border to move the zone.
* **More ways to select** (*Home ▸ Select*): Lasso, By type… (device types, link types, zones, markup, layers), Invert, None.
* A press that moves under 4 px is a click, so nothing gets nudged by accident. Ctrl/⌘- or Alt-drag duplicates. In a multi-selection, the first item is marked as the primary one, which alignment uses.

### Quick editing, legend, revisions, scaling and inventory
* **Right-click to configure a whole selection.** Change the link type (copper → fibre), line colour, width, style and arrows; device colour, fill, size, display and status; zone colour and style; and text size. *Select similar* picks every item with the same link type, device type or style.
* **Restyle from the legend.** Double-click a legend row, or use its button in the Legend panel. Change "10G fibre" to orange and every fibre link follows, and so do new ones. You can also rename the row, or change a device type's colour or display. If links of one type are styled differently, the legend shows a separate row for each look.
* **Revisions** (*Insert ▸ Revisions*, or the "Rev …" indicator in the status bar):
  * Changes are tracked against the last issued revision.
  * *New revision* bumps the number (1.0→1.1, A→B, P01→P02), logs the date, description and author, and can draw revision clouds with deltas around everything that changed. It can also clear clouds from earlier revisions.
  * Revision tables fill themselves from the history, and one can be added stacked above the title block.
  * When you save a changed drawing, the app asks whether to issue a new revision. It can instead issue the next one automatically, or not ask at all.
  * Clouds and deltas you add yourself are finalised with the revision you issue, and they live on a "Revisions" layer you can hide.
* **Scale** (*Arrange ▸ Scale…*, right-click, or drag a corner): scale the selection, or the whole page, by a percentage.
  * Devices keep their proportions and ports, and labels stay aligned.
  * Connector bends scale with the drawing, and racks move as whole units.
  * Zones are aware of their members: scaling a zone brings its contents, items never leave their zone, and nothing gets scaled into one.
  * Dragging a corner of a multi-selection keeps its aspect ratio (Shift frees it).
* **Inventory** (*Data ▸ Inventory*): choose and order columns from any field, custom fields, zone, subnet, rack/U, links or connected devices. Show one row per device or count identical rows like a BOM. Filter, sort, edit values in place (for example, fill in OS for many devices at once), then download a CSV for Excel, copy it, or place it on a page.
* **Show fields on the drawing.** Select devices, right-click ▸ *Show on drawing* ▸ *OS / firmware*, and only those devices show their OS under the label. Field names can be shown too. The same toggle is in *Data ▸ Show on drawing* and on each inventory column (👁).
* **Connectors meet the drawing.** Connection points sit on each icon's drawn outline, not its padded box. When links leave a device downwards, its name label moves beside the icon, but only if it fits there and you haven't placed it yourself.

### Visio import
Open or drop a Visio file anywhere (*File ▸ Import Visio drawing or stencil…*, *File ▸ Open*, or onto the canvas or the shapes panel).
* **Stencils** (`.vssx`, `.vssm`, and the older binary `.vss`) become a shape pack: one shape per master, drawn from the master's own geometry. Hidden masters and connectors are skipped. Importing the same stencil again replaces its pack.
* **Drawings** (`.vsdx`, `.vsdm`, `.vstx`, and the older binary `.vsd` / `.vst`) open as a new drawing, or their pages are added to the one you have.
  * Shapes keep their Visio look: lines, arcs, ellipses, curves, polylines and NURBS, groups (including vendor shapes dropped into groups), rotation and flips (text turns with them), fills and line styles, as defined by the shape, its master and its style sheets, and in Visio's stacking order.
  * **Vendor equipment pictures** — the EMF / WMF faceplates in Cisco, Fortinet, Palo Alto, Dell, Alcatel-Lucent, Meraki… stencils — are converted to vector drawings, so they look as in Visio and stay sharp at any zoom.
  * Connectors become links glued to the shapes they connect, keeping Visio's route (or re-routed around shapes if you choose). Lines that Visio left unglued but that end on a device are glued to it where they end, so moving the device drags them; a background panel that merely holds shapes (a building, a floor) is not a device. Line colour, weight, dash and arrows carry over, with plain crossings as in Visio.
  * **Lines drawn in pieces.** Many drawings draw one cable as several separate lines end to end. They really are separate in Visio too. With *Join lines drawn in pieces* (on by default in the import dialog) each chain becomes one link that looks the same and follows a moved device. Where three or more ends meet it is a junction and stays apart. Tolerances follow the drawing's scale.
  * Containers become zones. Pictures stay pictures, and text — including text inside groups — keeps Visio's font, size, colour, alignment and wrapping; text Visio hides stays hidden.
  * Curved connectors stay curved. Scaled pages (a 1:100 plan) come in at their paper size, with text and lines as Visio prints them.
  * Shape Data becomes device fields (IP, hostname, vendor, model, serial, OS…), data on the shapes inside a group included. Hyperlinks, layers, page sizes and background pages carry over.
  * Optionally, recognised network shapes (router, switch, firewall, server, AP, camera…) become Port's own devices, so they get connection points, design checks and the legend.
  * A drawing exported from Port comes back with its zones, devices, link types, interface names and connection points.
* **Limits:** binary files from Visio 5 and earlier can't be read; Shape Data and connector glue are not read from binary `.vsd` files. Pictures stored only as EMF+ (no plain EMF copy) show as placeholders. Visio themes, gradients, shadows and formulas that refer to other shapes fall back to the stored values.

## Using it

* **Drag** shapes from the left panel (or click to drop at the centre). Search understands synonyms: `fw`, `nvr`, `ap`, `plc`…
* **Connect**: hover a device and drag from a blue point or a quick-connect arrow to another device. Choose link type and routing in *Home ▸ Connector*.
* **Join lines**: *Home ▸ Connector ▸ Join lines*, the right-click menu or search. With nothing selected it joins every chain of lines on the page that end at the same point, have the same look and no arrowhead or glue at the joint. With one line selected it joins that line's chain. With several selected it ignores look and glue and joins the ones that touch (within 3 px); two lines with a real gap get a connecting segment. Locked and hidden lines stay out, and one undo brings the pieces back. *Analyze ▸ Check* reports a page with links in pieces and can join them.
* **Add icons from a drawing to your shapes**: right-click a shape ▸ *Add to shapes…* (also *Insert ▸ Media* and search). It works on Visio pictures, images, basic shapes and rack units, and in review mode, since the drawing itself doesn't change. A single shape goes in without its label; with several selected, choose one shape (labels included) or separate shapes. The same art is never added twice. *Shapes in this drawing* has a *Keep all* button. In the palette, right-click a shape to add it to My shapes, or rename or remove one that is there; a removed shape stays under *Shapes in this drawing* while the drawing uses it. My shapes stay in this browser, and drawings that use them carry a copy, as copied items and library entries do, so they also draw in another tab or on a colleague's machine.
* **Edit text**: double-click, `Enter` or `F2`. **Data**: right panel ▸ *Data* tab.
* **Zones**: *Insert ▸ Zone* or select devices ▸ *Wrap in zone*. Set the zone's subnet/VLAN in its *Data* tab.
* **Analyse**: *Analyze* ribbon tab, or the issue count in the status bar. `Esc` clears highlights, `F8` steps through findings.
* **Review**: *Review ▸ Review mode*, then *Comment* (or `C`) and click or drag on the drawing. *Review report* exports everything.
* **Find any tool**: the search box in the title bar, `Ctrl+K` or `/`.
* **Your drawings**: *File ▸ My drawings* (stored in this browser) or *File ▸ Save* for a portable `.json`.
* **Go back to an earlier version**: *File ▸ Version history* shows earlier states of the open drawing, each with a preview and what has changed since. *Go back to this version* keeps the present state first and is one undo step; *Open as a copy* leaves the drawing alone. A version is kept after a pause and about every ten minutes of work; older ones thin out to one an hour, a day, then a week. Versions you name stay. They are stored in this browser only, so *Back up all* and saved files don't hold them.
* **Bring your own icons**: *Shapes ▸ ＋ Import shapes* (files / ZIP / draw.io library) or *Packs… ▸ Import folder*.

### Storage notes
Browser storage is per site and per browser profile. On GitHub Pages every project under `zephyrsai.github.io` shares one origin, so data is kept under its own database names (`port-network-studio`, and `port-network-versions` for version history). Clearing site data removes stored drawings — use *Back up all* in *My drawings* or save files for anything important. *Make storage persistent* asks the browser not to evict the data under storage pressure.

### Privacy
Nothing is uploaded. The only network calls are the optional online icon search/picks (to `api.iconify.design`) and, on GitHub Pages, loading the app files. Share links carry the drawing in the URL **hash**, which browsers never send to servers.

---

## Development

Plain HTML + vanilla JavaScript, no framework, no build required to run — open `index.html` from any static server.

```
index.html          app shell
css/app.css         UI (light + dark)
js/core.js          document model, geometry, v1/v2 migration, IPv4 / IPv6 helpers
js/stencils.js      built-in icon library
js/packs/extended.js  curated open-licensed icons (generated by tools/build-packs.mjs)
js/shapes.js        basic shapes, racks, link types, themes, catalogue
js/router.js        orthogonal obstacle-avoiding connector router
js/layout.js        hierarchical / grid / radial / ring / force layouts
js/connectors.js    connector geometry, dynamic glue, side spreading, fan nesting, jumps
js/render.js        scene / overlay / rulers / overview rendering
js/analysis.js      SPOF, paths, traffic, PoE, racks, IP plan, design checks, reports
js/cctv.js          CCTV bitrate, storage and disks, and the calculator
js/io.js            files, SVG/PNG, draw.io, Visio export, share links, print
js/vsdx.js          dependency-free .vsdx writer (+ ZIP writer)
js/drawio.js        draw.io import: cells, styles, HTML labels and connectors → pages
js/visio.js         Visio import: .vssx stencils → shape packs, .vsdx drawings → pages (geometry, inheritance, glue, data)
js/shapekit.js      art of a shape or selection as a stencil (My shapes), rack height hints
js/joinlines.js     lines drawn in pieces → one connector: chains, merge, glue targets, page join (pure)
js/vsdbin.js        binary Visio (.vss / .vsd, versions 6 and 11) read into the same parts as a .vsdx (pure)
js/emf.js           EMF / WMF pictures → SVG (vendor faceplates in Visio stencils) (pure)
js/dxf.js           AutoCAD DXF writer (AC1018, millimetres, layers, blocks, hatches, text) (pure)
js/packs.js         shape packs, SVG sanitiser, importers, Iconify search, IndexedDB store
js/builder.js       auto-layout glue, CSV / NetBox / text / CDP / LLDP importers
js/templates.js     starter drawings
js/merge.js         add a template / drawing / page / zone block to a drawing (ids, layers, VLANs, subnets, hostnames)
js/tplpanel.js      Templates tab: drag and drop, add options, My templates, My drawings
js/scale.js         zone-aware scaling engine
js/versions.js      version history: which states are kept, storage, the dialog
js/revisions.js     revision log, change tracking, clouds / deltas, revision tables
js/quick.js         right-click quick configure, legend restyle, Scale dialog, revisions UI
js/inventory.js     inventory builder and per-device fields on the drawing
js/select.js        window / lasso / Alt-click / Tab selection, select by type
js/ports.js         arrange connection points (pure)
js/tour.js          first-run spotlight tour
js/racks.js         rack engine: U slots, heights, moves, locks, device mapping, power / heat / depth (pure)
js/rackui.js        add to rack, unit and rack commands, views, accessories, 0U PDUs and roof fan tray, space & power, Excel import preview
js/racksheet.js     a rack as an Excel / CSV table and back: export, matching, import plan, apply (pure)
js/xlsx.js          dependency-free .xlsx writer and reader (drop-down lists, frozen header, text columns)
js/app.js, actions.js, inspector.js, panels.js, workspace.js, main.js   editor UI
tests/              node:test suites (router, layout, vsdx, visio, join lines, shape kit, binary Visio, EMF, DXF, core/importers, merge, scale, revisions, ports, racks, rack sheets, xlsx)
tools/              build.mjs (cache-busting), build-packs.mjs, stencil preview
```

```bash
npm test             # node --test tests/*.test.js
npm run build        # stamp asset versions in index.html
npm run packs        # refresh js/packs/extended.js from the Iconify API
```

Third-party icon licences: see [NOTICE.md](NOTICE.md).
