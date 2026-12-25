## Rectangle
Rectangle  (typeKey 7)
extends ParametricPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  linkCornerRadius                   bool         key 164     = true
      Whether the TL corner radius defines all the radiuses
  cornerRadiusTL                AB   double       key 31      = 0
      Top left radius of the corners of this rectangle
  cornerRadiusTR                AB   double       key 161     = 0
      Top right radius of the corners of this rectangle
  cornerRadiusBL                AB   double       key 162     = 0
      Bottom left radius of the corners of this rectangle
  cornerRadiusBR                AB   double       key 163     = 0
      Bottom right radius of the corners of this rectangle

inherited from ParametricPath:
  width                         AB   double       key 20      = 0
      Width of the parametric path.
  height                        AB   double       key 21      = 0
      Height of the parametric path.
  originX                       AB   double       key 123     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 124     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

28 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Ellipse
Ellipse  (typeKey 4)
extends ParametricPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

inherited from ParametricPath:
  width                         AB   double       key 20      = 0
      Width of the parametric path.
  height                        AB   double       key 21      = 0
      Height of the parametric path.
  originX                       AB   double       key 123     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 124     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

23 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Polygon
Polygon  (typeKey 51)
extends ParametricPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  points                         B   uint         key 125     = 5
      The number of points for the polygon.
  cornerRadius                   B   double       key 126     = 0
      The corner radius.

inherited from ParametricPath:
  width                         AB   double       key 20      = 0
      Width of the parametric path.
  height                        AB   double       key 21      = 0
      Height of the parametric path.
  originX                       AB   double       key 123     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 124     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

25 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Star
Star  (typeKey 52)
extends Polygon > ParametricPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  innerRadius                   AB   double       key 127     = 0.5
      Percentage of width/height to project inner points of the star.

inherited from Polygon:
  points                         B   uint         key 125     = 5
      The number of points for the polygon.
  cornerRadius                   B   double       key 126     = 0
      The corner radius.

inherited from ParametricPath:
  width                         AB   double       key 20      = 0
      Width of the parametric path.
  height                        AB   double       key 21      = 0
      Height of the parametric path.
  originX                       AB   double       key 123     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 124     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

26 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Triangle
Triangle  (typeKey 8)
extends ParametricPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

inherited from ParametricPath:
  width                         AB   double       key 20      = 0
      Width of the parametric path.
  height                        AB   double       key 21      = 0
      Height of the parametric path.
  originX                       AB   double       key 123     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 124     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

23 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## PointsPath
PointsPath  (typeKey 16)
extends PointsCommonPath > Path > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

inherited from PointsCommonPath:
  isClosed                           bool         key 32      = false
      If the path should close back on its first vertex.

inherited from Path:
  pathFlags                          uint         key 128     = 0
      Bitmask on the path itself, separate from the component hidden attribute: bit 0 (1) stops the path drawing, bit 1 (2) marks its vertices counter-clockwise.
  isHole                        AB   bool         key 770
      With clockwise fill rule, this marks the path as a hole.

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

20 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## StraightVertex
StraightVertex  (typeKey 5)
extends PathVertex > Vertex > ContainerComponent > Component > ArtboardProvider

own properties:
  radius                        AB   double       key 26      = 0
      Radius of the vertex

inherited from Vertex:
  x                             AB   double       key 24      = 0
      X value for the translation of the vertex.
  y                             AB   double       key 25      = 0
      Y value for the translation of the vertex.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

6 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## CubicMirroredVertex
CubicMirroredVertex  (typeKey 35)
extends CubicVertex > PathVertex > Vertex > ContainerComponent > Component > ArtboardProvider

own properties:
  rotation                      AB   double       key 82      = 0
      The control points' angle.
  distance                      AB   double       key 83      = 0
      The control points' distance from the translation of the point.

inherited from Vertex:
  x                             AB   double       key 24      = 0
      X value for the translation of the vertex.
  y                             AB   double       key 25      = 0
      Y value for the translation of the vertex.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

7 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## CubicDetachedVertex
CubicDetachedVertex  (typeKey 6)
extends CubicVertex > PathVertex > Vertex > ContainerComponent > Component > ArtboardProvider

own properties:
  inRotation                    AB   double       key 84      = 0
      The in point's angle.
  inDistance                    AB   double       key 85      = 0
      The in point's distance from the translation of the point.
  outRotation                   AB   double       key 86      = 0
      The out point's angle.
  outDistance                   AB   double       key 87      = 0
      The out point's distance from the translation of the point.

inherited from Vertex:
  x                             AB   double       key 24      = 0
      X value for the translation of the vertex.
  y                             AB   double       key 25      = 0
      Y value for the translation of the vertex.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

9 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## CubicAsymmetricVertex
CubicAsymmetricVertex  (typeKey 34)
extends CubicVertex > PathVertex > Vertex > ContainerComponent > Component > ArtboardProvider

own properties:
  rotation                      AB   double       key 79      = 0
      The control points' angle.
  inDistance                    AB   double       key 80      = 0
      The in point's distance from the translation of the point.
  outDistance                   AB   double       key 81      = 0
      The out point's distance from the translation of the point.

inherited from Vertex:
  x                             AB   double       key 24      = 0
      X value for the translation of the vertex.
  y                             AB   double       key 25      = 0
      Y value for the translation of the vertex.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

8 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Fill
Fill  (typeKey 20)
extends ShapePaint > ContainerComponent > Component > ArtboardProvider

own properties:
  fillRule                           uint8        key 40      = nonZero
      accepts: nonZero (0), evenOdd (1), clockwise (2)

inherited from ShapePaint:
  isVisible                          bool         key 41      = true
  blendModeValue                     uint8        key 747     = inherit
      Shape paint blend mode value. 127 means inherit.
      accepts: inherit (127), srcOver (3), additive (12), screen (14), overlay (15), darken (16), lighten (17), colorDodge (18), colorBurn (19), hardLight (20), softLight (21), difference (22), exclusion (23), multiply (24), hue (25), saturation (26), color (27), luminosity (28)
  additiveAmount                AB   uint8        key 452     = 255
      How much of the additive blend mode to mix in, 0-255. Only meaningful when blendModeValue is additive.
  inkbleed                      AB   uint8        key 1152    = 0
      How far the paint bleeds out in screen space when the host renders with inkbleed (shrinkbleed), 0-255 where 255 is 1/2 px. 0 keeps the shrunk path's true size. Ignored by every other render mode.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

8 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Stroke
Stroke  (typeKey 24)
extends ShapePaint > ContainerComponent > Component > ArtboardProvider

own properties:
  thickness                     AB   double       key 47      = 1
  cap                                uint8        key 48      = butt
      accepts: butt (0), round (1), square (2)
  join                               uint8        key 49      = miter
      accepts: miter (0), round (1), bevel (2)
  transformAffectsStroke             bool         key 50      = true
  position                      AB   uint8        key 470     = center
      Where the stroke sits relative to the path's edge. Values match rive::StrokePosition.
      accepts: inside (0), center (1), outside (2)

inherited from ShapePaint:
  isVisible                          bool         key 41      = true
  blendModeValue                     uint8        key 747     = inherit
      Shape paint blend mode value. 127 means inherit.
      accepts: inherit (127), srcOver (3), additive (12), screen (14), overlay (15), darken (16), lighten (17), colorDodge (18), colorBurn (19), hardLight (20), softLight (21), difference (22), exclusion (23), multiply (24), hue (25), saturation (26), color (27), luminosity (28)
  additiveAmount                AB   uint8        key 452     = 255
      How much of the additive blend mode to mix in, 0-255. Only meaningful when blendModeValue is additive.
  inkbleed                      AB   uint8        key 1152    = 0
      How far the paint bleeds out in screen space when the host renders with inkbleed (shrinkbleed), 0-255 where 255 is 1/2 px. 0 keeps the shrunk path's true size. Ignored by every other render mode.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

12 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## SolidColor
SolidColor  (typeKey 18)
extends Component > ArtboardProvider

own properties:
  colorValue                    AB   Color        key 37      = 0xFF747474
  colorRed                      AB   uint         key 118     = 0
      Red channel (0-255) of the host colorValue. Passthrough view.
  colorGreen                    AB   uint         key 136     = 0
      Green channel (0-255) of the host colorValue. Passthrough view.
  colorBlue                     AB   uint         key 210     = 0
      Blue channel (0-255) of the host colorValue. Passthrough view.
  colorAlpha                    AB   uint         key 218     = 0
      Alpha channel (0-255) of the host colorValue. Passthrough view.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

8 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## LinearGradient
LinearGradient  (typeKey 22)
extends ContainerComponent > Component > ArtboardProvider

own properties:
  startX                        AB   double       key 42      = 0
  startY                        AB   double       key 33      = 0
  endX                          AB   double       key 34      = 0
  endY                          AB   double       key 35      = 0
  opacity                       AB   double       key 46      = 1
  transformX                    AB   double       key 1103    = 0
  transformY                    AB   double       key 1104    = 0
  transformRotation             AB   double       key 1105    = 0
  transformScaleX               AB   double       key 1106    = 1
  transformScaleY               AB   double       key 1107    = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

13 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## RadialGradient
RadialGradient  (typeKey 17)
extends LinearGradient > ContainerComponent > Component > ArtboardProvider

inherited from LinearGradient:
  startX                        AB   double       key 42      = 0
  startY                        AB   double       key 33      = 0
  endX                          AB   double       key 34      = 0
  endY                          AB   double       key 35      = 0
  opacity                       AB   double       key 46      = 1
  transformX                    AB   double       key 1103    = 0
  transformY                    AB   double       key 1104    = 0
  transformRotation             AB   double       key 1105    = 0
  transformScaleX               AB   double       key 1106    = 1
  transformScaleY               AB   double       key 1107    = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

13 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## GradientStop
GradientStop  (typeKey 19)
extends Component > ArtboardProvider

own properties:
  colorValue                    AB   Color        key 38      = 0xFFFFFFFF
  position                      AB   double       key 39      = 0
  colorRed                      AB   uint         key 118     = 0
      Red channel (0-255) of the host colorValue. Passthrough view.
  colorGreen                    AB   uint         key 136     = 0
      Green channel (0-255) of the host colorValue. Passthrough view.
  colorBlue                     AB   uint         key 210     = 0
      Blue channel (0-255) of the host colorValue. Passthrough view.
  colorAlpha                    AB   uint         key 218     = 0
      Alpha channel (0-255) of the host colorValue. Passthrough view.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

9 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## TrimPath
TrimPath  (typeKey 47)
extends Component > ArtboardProvider

own properties:
  start                         AB   double       key 114     = 0
  end                           AB   double       key 115     = 0
  offset                        AB   double       key 116     = 0
  modeValue                          uint         key 117     = 0
      Which TrimPathMode the trim uses: sequential (1) or synchronized (2). There is no 0 -- an explicit zero is rejected at build time, and an omitted attribute is authored to sequential.
      accepts: sequential (1), synchronized (2)

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

7 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## DashPath
DashPath  (typeKey 506)
extends ContainerComponent > Component > ArtboardProvider

own properties:
  offset                        AB   double       key 690     = 0
  offsetIsPercentage                 bool         key 691     = false

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

5 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Dash
Dash  (typeKey 507)
extends Component > ArtboardProvider

own properties:
  length                        AB   double       key 692     = 0
  lengthIsPercentage                 bool         key 693     = false

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

5 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Feather
Feather  (typeKey 533)
extends ContainerComponent > Component > ArtboardProvider

own properties:
  spaceValue                         uint         key 748     = world
      The transform space for the offset.
      accepts: world (0), local (1)
  strength                      AB   double       key 749     = 12
  offsetX                       AB   double       key 750     = 0
      X offset of the feather.
  offsetY                       AB   double       key 751     = 0
      Y offset of the feather.
  inner                         AB   bool         key 752     = false
      Whether it's an inner shadow.

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

8 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## CubicEaseInterpolator
CubicEaseInterpolator  (typeKey 28)
extends CubicInterpolator > KeyFrameInterpolator

inherited from CubicInterpolator:
  x1                                 double       key 63      = 0.42
  y1                                 double       key 64      = 0
  x2                                 double       key 65      = 0.58
  y2                                 double       key 66      = 1

4 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## ElasticInterpolator
ElasticInterpolator  (typeKey 174)
extends KeyFrameInterpolator

own properties:
  easingValue                        uint         key 405     = easeOut
      accepts: easeIn (0), easeOut (1), easeInOut (2)
  amplitude                          double       key 406     = 1
      The amplitude for the easing expressed as a percentage of the change.
  period                             double       key 407     = 1
      The period of the elastic expressed as a percentage of the time difference.

3 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## ClippingShape
ClippingShape  (typeKey 42)
extends Component > ArtboardProvider

own properties:
  sourceId                           Id           key 92
      Identifier used to track the node to use as a clipping source.
  fillRule                           uint8        key 93      = nonZero
      Fill rule to use when clipping: nonZero, evenOdd or clockwise.
      accepts: nonZero (0), evenOdd (1), clockwise (2)
  isVisible                     AB   bool         key 94      = true

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

6 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Shape
Shape  (typeKey 3)
extends Drawable > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  length                         BD  double       key 781     = 0

inherited from Drawable:
  blendModeValue                     uint8        key 23      = srcOver
      accepts: srcOver (3), additive (12), screen (14), overlay (15), darken (16), lighten (17), colorDodge (18), colorBurn (19), hardLight (20), softLight (21), difference (22), exclusion (23), multiply (24), hue (25), saturation (26), color (27), luminosity (28)
  additiveAmount                AB   uint8        key 450     = 255
      How much of the additive blend mode to mix in, 0-255. Only meaningful when blendModeValue is additive.
  drawableFlags                      uint16       key 129     = 0
  drawingPass                   AB   int16        key 1132    = -32768
      Global drawing pass, -16 to 15: a pass draws after every lower pass, across nested artboards. -32768 is auto, which inherits the nearest ancestor's pass (0 at the root).

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

22 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Node
Node  (typeKey 2)
extends TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

17 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Image
Image  (typeKey 100)
extends Drawable > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  assetId                        B   Id           key 206
      Image drawable for an image asset
  originX                       A    double       key 380     = 0.5
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       A    double       key 381     = 0.5
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).
  fit                                uint         key 974
      Fit type for the Image, determines how the image resizes within its layout container.
      accepts: resize (0), contain (1), cover (2), fitWidth (3), fitHeight (4), none (5), scaleDown (6), fill (7)
  alignmentX                         double       key 975
      Alignment value on X, determines how the image aligns horizontally in its layout container.
  alignmentY                         double       key 976
      Alignment value on Y, determines how the image aligns vertically in its layout container.
  samplerFilter                 AB   uint8        key 1076    = inherit
      Sampling filter override. 0=inherit from asset, 1=bilinear, 2=nearest.
      accepts: inherit (0), bilinear (1), nearest (2)
  samplerWrapX                  AB   uint8        key 1077    = inherit
      Horizontal wrap override. 0=inherit from asset, 1=clamp, 2=repeat, 3=mirror.
      accepts: inherit (0), clamp (1), repeat (2), mirror (3)
  samplerWrapY                  AB   uint8        key 1078    = inherit
      Vertical wrap override. 0=inherit from asset, 1=clamp, 2=repeat, 3=mirror.
      accepts: inherit (0), clamp (1), repeat (2), mirror (3)

inherited from Drawable:
  blendModeValue                     uint8        key 23      = srcOver
      accepts: srcOver (3), additive (12), screen (14), overlay (15), darken (16), lighten (17), colorDodge (18), colorBurn (19), hardLight (20), softLight (21), difference (22), exclusion (23), multiply (24), hue (25), saturation (26), color (27), luminosity (28)
  additiveAmount                AB   uint8        key 450     = 255
      How much of the additive blend mode to mix in, 0-255. Only meaningful when blendModeValue is additive.
  drawableFlags                      uint16       key 129     = 0
  drawingPass                   AB   int16        key 1132    = -32768
      Global drawing pass, -16 to 15: a pass draws after every lower pass, across nested artboards. -32768 is auto, which inherits the nearest ancestor's pass (0 at the root).

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

30 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.

## Text
Text  (typeKey 134)
extends Drawable > Node > TransformComponent > WorldTransformComponent > ContainerComponent > Component > ArtboardProvider

own properties:
  alignValue                     B   uint8        key 281     = left
      accepts: left (0), right (1), center (2), justify (3)
  sizingValue                    B   uint8        key 284     = autoWidth
      accepts: autoWidth (0), autoHeight (1), fixed (2)
  overflowValue                  B   uint8        key 287     = visible
      One of visible, hidden, clipped, ellipsis, fit.
      accepts: visible (0), hidden (1), clipped (2), ellipsis (3), fit (4), fitFontSize (5)
  width                         AB   double       key 285     = 0
      Width of the text object.
  height                        AB   double       key 286     = 0
      Height of the text object.
  originX                       AB   double       key 366     = 0.0
      Origin x in normalized coordinates (0.5 = center, 0 = left, 1 = right).
  originY                       AB   double       key 367     = 0.0
      Origin y in normalized coordinates (0.5 = center, 0 = top, 1 = bottom).
  paragraphSpacing              AB   double       key 371     = 0.0
  originValue                        uint8        key 377     = top
      Logical starting location of origin.
      accepts: top (0), baseline (1)
  wrapValue                      B   uint8        key 683     = wrap
      One of wrap, noWrap
      accepts: wrap (0), noWrap (1)
  wordBreakValue                 B   uint8        key 446     = breakWord
      One of breakWord, normal, breakAll. How the line breaker treats a word that doesn't fit the line. breakWord is the historical behavior: the word moves to its own line and is only cut when it still doesn't fit. normal never cuts a word, letting it overflow. breakAll cuts at any cluster so every line packs to the edge.
      accepts: breakWord (0), normal (1), breakAll (2)
  verticalAlignValue             B   uint8        key 685     = top
      accepts: top (0), bottom (1), middle (2)
  fitFromBaseline                    bool         key 703     = true
  fitFontSizeResizesBox              bool         key 315     = true
      When overflow is fitFontSize, report the *fitted* size to the layout so a hug slot tracks the text actually drawn. Off reproduces the pre-7.4 behavior, where the slot was measured at the authored font size and the shrunk text left dead space in it. Only honored by files at or above 7.4; older files keep the old behavior regardless.
  textRunListSource              B   Id           key 932
      Path to the list providing the text runs
  verticalTrimValue                  uint16       key 1026    = 0
      Packed bitflag to represent both bottom and top trim.
  verticalTrimTopValue          AB   uint8        key 1027    = none
      TextTrimTop edge (none/cap/ex/ink). Low byte of verticalTrimValue.
      accepts: none (0), cap (1), ex (2), ink (3)
  verticalTrimBottomValue       AB   uint8        key 1028    = none
      TextTrimBottom edge (none/alphabetic/text/ink). Second byte of verticalTrimValue.
      accepts: none (0), alphabetic (1), text (2), ink (3)
  language                       B   String       key 1126
      BCP 47 language tag of the text, like HTML's lang. Empty inherits it (a run from its text, a text from the host's system languages). Shaping and fallback fonts read it. Exported as languageId.
  languageId                      D  uint         key 1127    = -1
      Index of the language tag in the file's manifest names, written in place of language and resolved back into it while decoding.

inherited from Drawable:
  blendModeValue                     uint8        key 23      = srcOver
      accepts: srcOver (3), additive (12), screen (14), overlay (15), darken (16), lighten (17), colorDodge (18), colorBurn (19), hardLight (20), softLight (21), difference (22), exclusion (23), multiply (24), hue (25), saturation (26), color (27), luminosity (28)
  additiveAmount                AB   uint8        key 450     = 255
      How much of the additive blend mode to mix in, 0-255. Only meaningful when blendModeValue is additive.
  drawableFlags                      uint16       key 129     = 0
  drawingPass                   AB   int16        key 1132    = -32768
      Global drawing pass, -16 to 15: a pass draws after every lower pass, across nested artboards. -32768 is auto, which inherits the nearest ancestor's pass (0 at the root).

inherited from Node:
  x                             AB   double       key 13      = 0
  y                             AB   double       key 14      = 0
  computedLocalX                 BD  double       key 806     = 0
  computedLocalY                 BD  double       key 807     = 0
  computedWorldX                 BD  double       key 808     = 0
  computedWorldY                 BD  double       key 809     = 0
  computedRootX                  BD  double       key 864     = 0
  computedRootY                  BD  double       key 865     = 0
  computedWidth                  BD  double       key 810     = 0
  computedHeight                 BD  double       key 811     = 0

inherited from TransformComponent:
  rotation                      AB   double       key 15      = 0
  scaleX                        AB   double       key 16      = 1
  scaleY                        AB   double       key 17      = 1

inherited from WorldTransformComponent:
  opacity                       AB   double       key 18      = 1

inherited from Component:
  name                               String       key 4
      Non-unique identifier, used to give friendly names to elements in the hierarchy. Runtimes provide an API for finding components by this [name].
  parentId                           Id           key 5
      Identifier used to track parent ContainerComponent.
  flags                              uint         key 130     = 0
      Component state. Runtime export folds visibility and selectable state into drawable flags; editor-only flags stay in the editor.
      bits (write each as its own attribute, e.g. hidden="true"): hidden locked disconnected opaque guide isolated visibleOverride unlockedOverride participatesInLayout complexDependency selectable textStylePreview scopesDrawingPasses

41 properties.  A = animatable, B = bindable, D = derived (computed, not authored -- bind to it, do not set it).
Editor-only properties are hidden; --all shows them.
