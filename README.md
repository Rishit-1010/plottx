# PLOTTX
Whiteboard, Graph Calculator and Resistance Calculator. Plain HTML/CSS/JS, no build step, no backend.

## Run
Open `index.html`, or push this folder to a GitHub repo and enable Pages (Settings > Pages > deploy from branch, root).

## Files
- `index.html` page shell (menu, three workspaces)
- `css/style.css` tokens, glass surfaces, all layouts
- `js/util.js` helpers, colour picker, toast; `js/icons.js` icon set
- `js/mathparse.js` math parser/compiler (no eval); `js/geo.js` geometry engine shared by Whiteboard and Graph
- `js/wb-draw.js`, `js/whiteboard.js` Whiteboard; `js/graph.js` Graph Calculator; `js/resistor.js` Resistance Calculator
- `js/app.js` workspace switching, menu, save/open/export
