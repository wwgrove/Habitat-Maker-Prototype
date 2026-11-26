# Basket Studio

Run `npm install` once to install the local STL triangulation dependency, then open `index.html` in a modern browser (or serve this folder locally).

The GitHub Pages workflow tests the project and publishes the app with its STL dependency on pushes to `main`. In the repository's Pages settings, use **GitHub Actions** as the build and deployment source.

Choose a starting silhouette and adjust its top, middle and bottom diameters, height, sides and panel rows. Enter decimal dimensions directly in the numeric fields, or use the sliders for the overall dimensions. Drag the model to rotate it and scroll over it to zoom. Both ends are open; use the Top and Bottom buttons to look through either opening. Panel and row gaps use the selected units and are limited in the preview when a gap would consume a panel.

Enable **Lock basket proportions** to resize height and all three diameters together. Hole diameter, ring width, panel gaps, material thickness and rope thickness remain unchanged. The change is rejected if a linked dimension would exceed its allowed range. Changing the starting-shape preset still applies that preset's dimensions.

For small-scale models, height and diameters can be set as low as 1 mm, and hole diameters and material thickness as low as 0.1 mm. These software limits are not manufacturing recommendations. As the basket shrinks, adjust the ring width, panel gaps and hole positions as needed; the app blocks export if they no longer fit. Keep export scale at 100% to preserve the specified hole diameters.

Hover over or focus a design control to see an editing label and a dimension arrow or location marker on the model.

Choose a panel preset, drag its points, or select **Draw new shape** and click points around the outline in order. Finish the sketch to apply it to every panel. The outline is mapped into each frame bay and adapts to the local taper. The corner radius rounds the panel's vertices in the flattened layout; it is automatically reduced where adjacent edges are too short. Thickness and layers are represented in the preview. Alternating-row staggering shifts the panel position by half a bay.

Select millimetres, centimetres or inches to change how dimensions are entered and displayed; the underlying design size remains unchanged. Adjust **Runner rope thickness** to change the previewed rope width; very thin ropes have a minimum on-screen width for visibility. Choose a polygon or a perfect circular cut for each ring independently. Enable **Add intermediate ring** to add a third ring and set its position as a percentage of the height from the top. Its diameter follows the basket profile; its width, hole settings and thickness match the other rings. Circular rings pass through the frame vertices while panel bays remain flat-sided. Each ring is a single flat piece with the same material thickness as one panel layer; panel stacking does not stack the rings. The app does not calculate interference between an intermediate ring and the panels: check their fit and assembly before fabrication.

Set the panel hole diameter and choose **Place holes**, then click the sketch to add panel-hole centers. Drag a hole to reposition it, or select it and press **Delete** or use **Remove selected hole**. Locations repeat on every panel and layer; the physical diameter stays constant as panels adapt to each row. In **Frame details**, set the independent ring hole diameter and the number of extra holes per bay. Every ring has a hole at each runner and the specified number evenly spaced between each pair of runners, even when runners are hidden. Valid holes are shown as openings in the preview; invalid placements appear red. Export is blocked when holes touch an edge or another hole on any panel row or ring. Existing saved designs retain their former hole diameter for both panels and rings.

Select a hole to mirror it left/right or top/bottom across the dashed centerlines of the panel bay. The new mirrored hole becomes selected. Use **Same height** or **Same position** to align all holes to the selected hole in the sketch. Undo is available for the latest alignment or mirror until another hole is added, moved or removed. Alignment uses relative positions in the bay, so vertical alignment follows the taper rather than forming a straight line in a flattened tapered panel. Check the warning after aligning or mirroring: the resulting holes may overlap or fall outside a panel.

The design is saved in browser storage when available. Download and load a JSON design file to back it up or move it to another browser. Reset returns to the initial design.

## STL and laser-cut exports

Export SVG or EPS vector outlines at 100% for the dimensions shown in the app, or enter an export percentage to scale every outline uniformly. SVG uses millimetres and EPS uses PostScript points (72 points per inch), irrespective of display units. The Illustrator option is an SVG that Illustrator can open, not a native AI file. The layout contains one outline and the specified holes for each panel layer, plus all enabled rings with open centers and runner holes. Rope runners are not exported. The ring diameters in the controls are measured at the frame vertex centerlines; ring width extends equally inward and outward.

The export is blocked if a row crosses a change in profile slope, staggering wraps a panel over a frame corner, gaps are too large, a ring opening would close, or the intermediate ring touches an end ring. Use an even row count to put a row boundary at the profile midpoint, or make the middle diameter the average of the top and bottom diameters for a straight taper.

Set the bed/sheet width, height, and spacing in the selected display units. All formats use the same dimensions, and the spacing is also used as an edge margin. The scale changes the parts (including STL thickness and holes), not the bed size or spacing. Export is blocked if the automatic layout cannot fit all parts on one bed/sheet. It tries several rectangular bounding-box arrangements with 90-degree rotation; it is not guaranteed to find an optimal fit and does not nest parts inside rings.

STL is a binary file of separate flat solids placed on the bed, one per panel layer and one per ring. Each has the thickness of a single panel layer and includes its through-holes. STL coordinates are in millimetres, although STL itself has no unit metadata. Circular edges are approximated with 96 segments for rings and 48 for holes; SVG and EPS retain exact circles. STL export is blocked if a ring hole is too close to the approximated circular edge. Import STL at 1 mm per unit and check it in your slicer.

This is an exploratory concept tool, not an engineering model. Exports do not account for rope routing, kerf, tolerances or material-strength calculations. Verify scale, hole positions, fit, structural safety and fish safety with a test cut before fabrication or deployment.
