BACKTRACE — DRAWING TOOLS SPECIFICATION

Module: Chart Drawing and Annotation Engine
Product: Backtrace
Version: 1.1
Status: Proposed Development Specification

---

1. MODULE OVERVIEW

The Backtrace Drawing Engine will provide users with a comprehensive collection of tools for technical analysis, chart annotation, measurement, pattern identification, and trade planning.

The drawing engine must be independent of the chart-rendering library so that drawing functionality can be maintained, extended, and reused without depending on a specific charting provider.

All drawings must remain accurately anchored to their corresponding time and price coordinates when users zoom, pan, resize, or change chart timeframes.

The platform should not impose artificial subscription-based restrictions on the number of drawings users can create.

2. DRAWING TOOL CATEGORIES

2.1 Cursor and Selection Tools

No.| Tool| Description
1| Crosshair| Displays the intersection of time and price coordinates.
2| Cursor| Standard pointer for interacting with the chart.
3| Eraser| Removes selected drawings.
4| Drawing Selection| Selects existing drawings for editing or management.

2.2 Line Tools

No.| Tool| Description
5| Trend Line| Draws a line between two points.
6| Extended Line| Draws a line that extends in both directions.
7| Trend Angle| Measures and displays the angle of a trend line.
8| Horizontal Line| Draws a horizontal line across the chart.
9| Horizontal Ray| Extends a horizontal line in one direction.
10| Vertical Line| Draws a vertical line at a selected time.
11| Cross Line| Combines horizontal and vertical lines.
12| Ray| Draws a line extending from an initial point in one direction.
13| Info Line| Measures the price and time difference between two points.
14| Trend Line with Arrows| Draws a trend line with configurable arrowheads.

2.3 Channel Tools

No.| Tool| Description
15| Parallel Channel| Draws two parallel lines around price movement.
16| Regression Trend| Displays a linear regression trend line.
17| Regression Trend Channel| Displays a regression line with upper and lower boundaries.
18| Flat Top/Bottom Channel| Creates a channel with a horizontal upper or lower boundary.
19| Disjoint Channel| Creates a channel using independently positioned boundaries.
20| Schiff Pitchfork| Creates a Schiff-style pitchfork.
21| Modified Schiff Pitchfork| Creates a modified Schiff pitchfork.
22| Andrews Pitchfork| Creates a three-point pitchfork.
23| Inside Pitchfork| Creates an inside pitchfork variation.

2.4 Geometric Shape Tools

No.| Tool| Description
24| Rectangle| Draws a rectangular area on the chart.
25| Rotated Rectangle| Draws a rectangle at an adjustable angle.
26| Path| Creates a connected freeform path.
27| Brush| Allows freehand drawing.
28| Highlighter| Highlights chart areas with a translucent stroke.
29| Circle| Draws a circle.
30| Ellipse| Draws an ellipse.
31| Triangle| Draws a triangle.
32| Arc| Draws an arc between selected points.
33| Curve| Draws a curved line.
34| Polyline| Connects multiple points using straight segments.
35| Polygon| Creates a closed shape using multiple points.

2.5 Fibonacci Tools

No.| Tool| Description
36| Fibonacci Retracement| Displays Fibonacci retracement levels between two price points.
37| Trend-Based Fibonacci Extension| Projects Fibonacci extension levels using three points.
38| Fibonacci Channel| Displays Fibonacci levels within a channel.
39| Fibonacci Time Zone| Displays vertical Fibonacci-based time intervals.
40| Fibonacci Speed Resistance Fan| Displays diagonal Fibonacci resistance and support lines.
41| Fibonacci Trend-Based Time| Projects time intervals using Fibonacci relationships.
42| Fibonacci Circles| Displays circular Fibonacci levels.
43| Fibonacci Spiral| Creates a Fibonacci-based spiral.
44| Fibonacci Arcs| Displays curved Fibonacci levels.
45| Fibonacci Wedge| Displays Fibonacci-based wedge levels.
46| Pitchfan| Displays Fibonacci-based pitchfan lines.

Default Fibonacci Levels

The Fibonacci tools should support the following default levels:

- 0.000
- 0.236
- 0.382
- 0.500
- 0.618
- 0.786
- 1.000
- 1.272
- 1.618

Users must be able to:

- Add custom levels.
- Remove levels.
- Edit level values.
- Change individual level colours.
- Enable or disable individual levels.
- Reverse the direction of the Fibonacci drawing.
- Display or hide price labels.
- Display or hide percentage labels.
- Extend levels to the left or right where applicable.

2.6 Gann Tools

No.| Tool| Description
47| Gann Box| Creates a Gann analysis box.
48| Gann Square Fixed| Creates a fixed Gann square.
49| Gann Square| Creates a configurable Gann square.
50| Gann Fan| Displays Gann angle lines.
51| Gann Square 9| Provides a Square of Nine analysis tool.

2.7 Pattern Drawing Tools

No.| Tool| Description
52| Elliott Impulse Wave| Marks an Elliott impulse wave structure.
53| Elliott Correction Wave| Marks an Elliott corrective wave structure.
54| Elliott Triangle Wave| Marks an Elliott triangle wave structure.
55| Elliott Double Combination| Marks a double-combination wave structure.
56| Elliott Triple Combination| Marks a triple-combination wave structure.
57| ABCD Pattern| Draws an ABCD price pattern.
58| Three Drives Pattern| Draws a three-drives pattern.
59| Head and Shoulders| Marks a head-and-shoulders pattern.
60| XABCD Pattern| Draws a five-point harmonic pattern.
61| Cypher Pattern| Draws a Cypher harmonic pattern.
62| Triangle Pattern| Marks a triangle formation.
63| Three-Point Pattern| Connects three selected chart points.

2.8 Measurement and Position Tools

No.| Tool| Description
64| Price Range| Measures the price difference between two points.
65| Date Range| Measures the time difference between two points.
66| Date and Price Range| Measures both time and price differences.
67| Long Position| Visualises a potential long trade, including entry, stop loss and take profit.
68| Short Position| Visualises a potential short trade, including entry, stop loss and take profit.
69| Forecast| Projects a possible future price movement.
70| Bars Pattern| Copies and positions a selected historical candle pattern.
71| Ghost Feed| Displays a visual projection of possible future price movement.
72| Projection| Projects price movement or chart structures into the future.

Long and Short Position tools should calculate and display:

- Entry price.
- Stop-loss price.
- Take-profit price.
- Potential risk.
- Potential reward.
- Risk-to-reward ratio.
- Percentage risk and reward.
- Price distance between entry and exit levels.

These calculations are analytical estimates and must not be presented as actual executed trades.

2.9 Text and Annotation Tools

No.| Tool| Description
73| Text| Adds text directly to the chart.
74| Anchored Text| Adds text attached to a specific time and price coordinate.
75| Note| Adds a note to a chart location.
76| Callout| Adds a labelled callout with a pointer.
77| Price Label| Displays a label at a selected price level.
78| Price Note| Adds a note associated with a price level.
79| Signpost| Displays a labelled directional marker.
80| Flag Mark| Places a flag marker on the chart.
81| Arrow Marker| Places an arrow at a selected location.
82| Pin| Places a pin-style marker.
83| Emoji| Places an emoji on the chart.

---

3. REUSABLE COLOUR PALETTE AND COLOUR PICKER

3.1 Overview

Backtrace must implement a reusable colour management system that can be accessed by all drawing tools.

Instead of creating separate colour selectors for individual drawing tools, the platform should provide one shared colour palette and colour picker component.

The same colour management component should be reusable across:

- Lines.
- Channels.
- Geometric shapes.
- Fibonacci tools.
- Gann tools.
- Pattern drawings.
- Text and annotations.
- Measurement tools.
- Position tools.

3.2 Colour Palette

The colour palette should provide a collection of predefined colours grouped into useful categories.

Suggested default palette:

Basic Colours

- Black
- White
- Red
- Green
- Blue
- Yellow
- Orange
- Purple
- Pink
- Brown
- Grey

Extended Colours

- Light red
- Dark red
- Light green
- Dark green
- Light blue
- Dark blue
- Light orange
- Dark orange
- Light purple
- Dark purple
- Cyan
- Magenta
- Teal
- Gold
- Silver

Recent Colours

- Display recently used colours.
- Allow users to quickly reuse previously selected colours.
- Preserve recent colours between sessions.

Custom Colours

- Allow users to create and save custom colours.
- Allow users to remove custom colours.
- Allow users to organise saved colours.
- Make saved colours available across all drawing tools.

3.3 Colour Picker

The colour picker should allow users to select colours through:

1. Visual colour selection.
2. HEX input.
3. RGB input.
4. HSL input.
5. Opacity/transparency adjustment.

Example colour values:

- HEX: #FF0000
- RGB: 255, 0, 0
- HSL: 0°, 100%, 50%

The selected colour should update the drawing preview immediately.

3.4 Opacity and Transparency

Users should be able to adjust the opacity of drawings independently of their selected colour.

Opacity should support a range from 0% to 100%.

The system should distinguish between:

- Line opacity.
- Fill opacity.
- Text opacity.
- Background opacity.

For example, a rectangle could have a solid red border and a transparent red fill.

3.5 Default Colour Behaviour

- Newly created drawings should use the platform's default drawing colour.
- Each tool may have its own remembered styling preferences.
- Users should be able to change the default colour for all new drawings.
- Users should be able to apply a selected colour to an existing drawing.
- The last-used colour should be easily accessible.
- Colour preferences should persist across sessions.

---

4. DRAWING STYLING AND CUSTOMISATION

Every drawing tool should support the styling properties relevant to its drawing type.

4.1 Line Styling

Applicable to line-based drawings, channels, Fibonacci lines, Gann lines and other relevant tools.

Users should be able to configure:

- Line colour.
- Line thickness.
- Line opacity.
- Line style.
- Start arrow.
- End arrow.
- Line extension.
- Visibility.

Supported line styles:

- Solid.
- Dashed.
- Dotted.

Suggested line thickness options:

- 1 px.
- 2 px.
- 3 px.
- 4 px.
- 5 px.
- Custom thickness where supported.

4.2 Fill Styling

Applicable to rectangles, circles, ellipses, polygons, channels, Fibonacci areas and other filled shapes.

Users should be able to configure:

- Fill colour.
- Fill opacity.
- Border colour.
- Border opacity.
- Border thickness.
- Border style.
- Enable or disable fill.
- Enable or disable border.

4.3 Text Styling

Applicable to text, notes, labels, callouts and annotations.

Users should be able to configure:

- Text colour.
- Font size.
- Font family where supported.
- Bold.
- Italic.
- Underline.
- Text alignment.
- Background colour.
- Background opacity.
- Border colour.
- Text position.
- Padding.

4.4 Fibonacci Styling

Fibonacci tools should support:

- Individual colour selection for each level.
- Individual level visibility.
- Individual line thickness.
- Individual line styles.
- Level labels.
- Price labels.
- Percentage labels.
- Fill colours between selected levels.
- Custom Fibonacci level configurations.
- Saving and reusing Fibonacci templates.

4.5 Pattern Styling

Pattern tools should support:

- Individual segment colours.
- Pattern boundary colours.
- Label colours.
- Text size.
- Line thickness.
- Line styles.
- Background and fill opacity.
- Visibility of individual points and labels.

4.6 Position Tool Styling

Long and Short Position tools should support:

- Entry line colour.
- Stop-loss area colour.
- Take-profit area colour.
- Risk area opacity.
- Reward area opacity.
- Entry, stop-loss and take-profit labels.
- Custom text colours.
- Custom border colours.
- Visibility of calculated values.

The default colours should be configurable rather than permanently fixed.

---

5. DRAWING MANAGEMENT FUNCTIONALITY

The drawing engine must provide comprehensive management of existing drawings.

5.1 Selection and Editing

Users should be able to:

- Select a drawing.
- Move a drawing.
- Resize a drawing.
- Adjust its anchor points.
- Edit its text.
- Modify its styling.
- Duplicate a drawing.
- Delete a drawing.
- Lock and unlock a drawing.
- Hide and show a drawing.

5.2 Copy and Paste

Users should be able to:

- Copy selected drawings.
- Paste drawings onto the same chart.
- Duplicate drawings.
- Preserve drawing styles when copying.
- Preserve relevant drawing properties when duplicating.

5.3 Grouping

Users should be able to:

- Select multiple drawings.
- Group selected drawings.
- Ungroup drawings.
- Move grouped drawings together.
- Delete grouped drawings.
- Apply supported styling changes to multiple selected drawings.

5.4 Drawing Visibility

Users should be able to:

- Hide individual drawings.
- Show hidden drawings.
- Hide all drawings.
- Show all drawings.
- Lock drawings to prevent accidental modification.

5.5 Drawing Templates

Users should be able to save commonly used drawing configurations as templates.

Examples:

- Fibonacci templates.
- Trend line templates.
- Channel templates.
- Rectangle templates.
- Text templates.

Templates should preserve relevant colour, opacity, line thickness, line style, and other applicable properties.

5.6 Drawing Management Panel

Backtrace should include a dedicated drawing management panel.

The panel should display all drawings associated with the active chart.

Users should be able to:

- View all drawings.
- Rename drawings.
- Select drawings.
- Hide or show drawings.
- Lock or unlock drawings.
- Delete drawings.
- Group drawings.
- Organise drawings.
- Search drawings by name or type.

---

6. UNDO AND REDO SYSTEM

The drawing engine must implement a reliable undo and redo system.

Supported operations should include:

- Creating a drawing.
- Deleting a drawing.
- Moving a drawing.
- Resizing a drawing.
- Editing drawing properties.
- Changing colours.
- Changing opacity.
- Changing line thickness.
- Changing line style.
- Duplicating drawings.
- Grouping and ungrouping drawings.
- Hiding and showing drawings.
- Locking and unlocking drawings.

Suggested keyboard shortcuts:

Shortcut| Action
Ctrl + Z| Undo
Ctrl + Shift + Z| Redo
Ctrl + C| Copy
Ctrl + V| Paste
Delete| Delete selected drawing
Esc| Cancel current drawing operation
Ctrl + A| Select all drawings where applicable

The system should use a structured drawing command/history mechanism so that undo and redo operations remain predictable.

---

7. DRAWING ENGINE TECHNICAL REQUIREMENTS

7.1 Coordinate System

Drawings must be stored using chart coordinates rather than fixed screen coordinates.

Each drawing should maintain its relationship with:

- Time.
- Price.
- Chart identity.
- Instrument.
- Workspace.

Drawings must remain correctly positioned when:

- The user zooms in or out.
- The user scrolls horizontally.
- The chart is resized.
- The price scale changes.
- The timeframe changes.

7.2 Drawing Persistence

Drawings should be saved automatically.

The system should support:

- Local persistence.
- Cloud persistence for authenticated users.
- Workspace-level drawing storage.
- Chart-level drawing organisation.
- Restoration after page refresh.
- Synchronisation between supported devices.

7.3 Performance

The drawing engine should:

- Support a large number of drawings without unnecessary performance degradation.
- Render only relevant drawings efficiently.
- Use efficient hit detection and selection.
- Avoid unnecessary full-chart redraws.
- Debounce persistence operations.
- Preserve drawings during chart updates.
- Avoid silently deleting drawings when performance limits are reached.

7.4 Magnet Mode

Magnet mode should allow users to snap drawing anchor points to relevant candle prices.

Supported snapping targets should include:

- Open.
- High.
- Low.
- Close.

Users should be able to enable or disable magnet mode.

7.5 Drawing Data Structure

The implementation should use a structured, extensible drawing model.

Each drawing should support:

- Unique identifier.
- Drawing type.
- Drawing name.
- Anchor coordinates.
- Styling configuration.
- Visibility state.
- Lock state.
- Workspace association.
- Chart association.
- Creation timestamp.
- Last modification timestamp.

The data model should support different drawing types without forcing every tool into the same coordinate or styling structure.

For example, Fibonacci drawings need configurable levels, while text drawings need text properties and position drawings need entry, stop-loss and take-profit values.

Use type-specific data structures and validation rather than relying entirely on one generic drawing object.

---

8. DRAWING TOOLBAR ORGANISATION

The left-hand drawing toolbar should organise tools into collapsible categories.

Suggested structure:

1. Cursor and Selection
2. Lines
3. Channels
4. Geometric Shapes
5. Fibonacci
6. Gann
7. Patterns
8. Measurement and Position
9. Text and Annotations

The toolbar should support:

- Tool icons.
- Tooltips.
- Recently used tools.
- Favourite tools.
- Search functionality.
- Expandable tool categories.
- Active tool highlighting.
- Keyboard shortcuts where appropriate.

When a user selects a drawing tool, the cursor should change to indicate the active drawing operation.

Users should be able to cancel an active drawing operation using Escape or by selecting another tool.

---

9. DEVELOPMENT PRIORITY

The drawing engine should be implemented incrementally.

Priority 0 — Essential Foundation

- Cursor.
- Crosshair.
- Drawing selection.
- Trend Line.
- Horizontal Line.
- Horizontal Ray.
- Vertical Line.
- Ray.
- Rectangle.
- Text.
- Colour palette.
- Colour picker.
- Line styling.
- Fill styling.
- Basic drawing persistence.
- Undo and redo.

Priority 1 — Core Technical Analysis

- Parallel Channel.
- Fibonacci Retracement.
- Trend-Based Fibonacci Extension.
- Brush.
- Highlighter.
- Circle.
- Ellipse.
- Triangle.
- Price Range.
- Date Range.
- Date and Price Range.
- Long Position.
- Short Position.
- Drawing management panel.

Priority 2 — Advanced Drawing Tools

- Fibonacci Channel.
- Fibonacci Arcs.
- Fibonacci Fan.
- Fibonacci Circles.
- Fibonacci Time Zone.
- Pitchfork tools.
- Regression Trend Channel.
- Gann tools.
- Polygon.
- Polyline.
- Curve.
- Advanced pattern tools.

Priority 3 — Extended Functionality

- Advanced Elliott Wave tools.
- Harmonic pattern tools.
- Forecast and Projection.
- Ghost Feed.
- Advanced drawing templates.
- Advanced grouping and organisation.

---

10. ACCEPTANCE CRITERIA

The drawing engine will be considered functionally complete when:

1. Users can create all implemented drawing types.
2. Drawings remain anchored to their correct chart coordinates.
3. Users can select, move, resize, edit and delete drawings.
4. Users can customise drawing colours and styles.
5. A reusable colour palette and colour picker are available across drawing tools.
6. Users can enter HEX, RGB and HSL colour values.
7. Users can adjust opacity and transparency.
8. Users can save and reuse custom colours.
9. Users can undo and redo drawing operations.
10. Drawings persist after refreshing the page.
11. Drawings can be organised through the drawing management panel.
12. Users can lock, hide, show and duplicate drawings.
13. The system can handle a large collection of drawings efficiently.
14. Drawing data can be synchronised with the user's workspace.
15. The drawing architecture allows new tools to be added without rewriting the entire drawing engine.

---

11. IMPORTANT IMPLEMENTATION PRINCIPLES

- The drawing engine must be modular.
- The colour palette and colour picker must be reusable components.
- Styling configurations should be reusable across compatible drawing types.
- Every drawing type should define its own required properties and behaviour.
- Drawing logic should remain independent of the chart-rendering library.
- Drawings should use time-price anchors rather than fixed screen positions.
- The system should support future drawing tools without major architectural changes.
- Users should retain access to their drawings without artificial subscription restrictions.
- The initial release should prioritise reliability and usability over implementing every advanced drawing tool immediately.

End of Drawing Tools Specification.