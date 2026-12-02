"""Draw the original Skidmore cast and design board as editable SVG."""
from html import escape
from math import hypot, sin, pi
from pathlib import Path
from random import Random
from sys import argv

from street import draw_street

INK = "#170b08"
FINE = "#4d140a"
CREAM = "#f5e6c7"
LAV = "#b8b4d8"
BLUE = "#45539a"
SKIN = "#df8671"
GOLD = "#c99a52"
SKIN_LIT = "#eda28c"
SKIN_DARK = "#ac534f"
BLUE_DARK = "#30396e"
BLUE_LIT = "#6675ad"
PAPER = "#f4ead8"
TEXT_SOFT = "#684b42"


def path(d, fill=INK, opacity=1):
    return f'<path d="{d}" fill="{fill}" opacity="{opacity}"/>'


def outline(d):
    return f'<path d="{d}" fill="{INK}" filter="url(#thin-outline)"/>'


def rect(x, y, w, h, fill, opacity=1):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{fill}" opacity="{opacity}"/>'


def oval(x, y, rx, ry, fill=INK, opacity=1):
    return f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="{fill}" opacity="{opacity}"/>'


def group(children, transform="", attrs=""):
    return f'<g transform="{transform}" {attrs}>' + "".join(children) + "</g>"


def label(x, y, words, size=15, color=INK, family="Arial", weight=400, tracking=0):
    return (f'<text x="{x}" y="{y}" fill="{color}" font-family="{family}" '
            f'font-size="{size}" font-weight="{weight}" letter-spacing="{tracking}">'
            f'{escape(words)}</text>')


def ink(points, width=2, color=INK, opacity=1):
    """Taper a variable-width ink ribbon along a Catmull–Rom path."""
    if len(points) == 2:
        a, b = points
        points = [a, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), b]
    knots = [points[0], *points, points[-1]]
    curve = []
    for index in range(len(points) - 1):
        a, b, c, d = knots[index:index + 4]
        for step in range(6):
            t = step / 6
            curve.append(tuple(
                0.5 * ((2 * b[k]) + (-a[k] + c[k]) * t
                       + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t**2
                       + (-a[k] + 3 * b[k] - 3 * c[k] + d[k]) * t**3)
                for k in range(2)
            ))
    curve.append(points[-1])
    sides = [[], []]
    for index, (x, y) in enumerate(curve):
        left = curve[max(0, index - 1)]
        right = curve[min(len(curve) - 1, index + 1)]
        dx, dy = right[0] - left[0], right[1] - left[1]
        length = hypot(dx, dy) or 1
        t = index / (len(curve) - 1)
        pressure = width * (0.08 + 0.92 * sin(pi * t) ** 0.48) / 2
        wobble = sin(index * 1.41) * 0.13
        for side, sign in zip(sides, (-1, 1)):
            offset = sign * pressure + wobble
            side.append((x - dy / length * offset, y + dx / length * offset))
    return path("M" + " ".join(f"{x:.2f},{y:.2f}" for x, y in sides[0] + sides[1][::-1]) + "Z",
                color, opacity)


def marks(strokes, width=1.7, color=FINE, opacity=0.78):
    return "".join(ink(item, width, color, opacity) for item in strokes)


def stipple(cx, cy, rx, ry, count, seed, color=FINE, opacity=0.48, length=4):
    rng = Random(seed)
    detail = []
    while len(detail) < count:
        x, y = rng.uniform(-1, 1), rng.uniform(-1, 1)
        if x*x + y*y <= 1:
            start = cx + x*rx, cy + y*ry
            detail.append((start, (start[0] + rng.uniform(-1.8, 2.3),
                                   start[1] + rng.uniform(0.7, length))))
    return marks(detail, 1.05, color, opacity)


def eyes_for_ken(emotion):
    if emotion == "shock":
        return "".join([
            path("M126 119C122 103 132 96 146 97C160 99 167 111 165 126C158 141 132 139 126 119Z"),
            path("M129 119C126 108 131 101 145 101C158 102 164 111 161 123C157 135 135 134 129 119Z", LAV),
            oval(145, 118, 3.0, 3.8),
            path("M174 119C171 107 180 100 192 102C204 104 209 116 203 128C194 140 176 134 174 119Z"),
            path("M177 119C176 110 181 104 192 106C202 108 205 116 200 125C192 135 178 130 177 119Z", LAV),
            oval(192, 119, 2.6, 3.4),
            marks([[(123, 101), (139, 90), (158, 92)], [(177, 96), (192, 94), (205, 101)]], 3.3, INK, 1),
        ])
    if emotion == "blink":
        return marks([[(128, 118), (143, 123), (159, 119)], [(178, 121), (190, 126), (202, 122)],
                      [(122, 107), (143, 105), (160, 112)], [(176, 111), (192, 108), (204, 115)]], 3.8, INK, 1)
    left = "M129 118Q144 105 161 119Q144 132 129 118Z"
    right = "M177 121Q190 109 204 123Q190 132 177 121Z"
    brows = [[(122, 107), (141, 102), (160, 110)], [(174, 110), (188, 105), (204, 113)]]
    if emotion == "anger":
        brows = [[(121, 98), (142, 105), (165, 120)], [(174, 120), (189, 109), (206, 104)]]
    if emotion == "smug":
        brows = [[(122, 106), (136, 99), (159, 105)], [(176, 116), (190, 112), (204, 118)]]
    gaze = 4 if emotion == "smug" else 0
    return "".join([path(left, LAV), path(right, LAV), oval(147 + gaze, 118, 5, 5.8),
                    oval(194 + gaze, 121, 4.3, 5.3),
                    marks([[(129, 119), (144, 113), (161, 119)],
                           [(177, 122), (191, 116), (204, 123)]], 4, INK, 1),
                    marks(brows, 4.1, INK, 1)])


def mouth_for_ken(emotion):
    if emotion == "shock":
        return "".join([
            path("M153 176C165 164 191 167 203 180C218 197 202 225 182 228C158 229 141 199 153 176Z"),
            path("M158 178Q182 168 200 184Q182 196 153 186Z", CREAM),
            path("M160 212Q177 198 194 207L198 213Q181 232 160 212Z", SKIN_DARK),
            path("M158 212Q179 222 201 212Q185 232 165 222Z", CREAM),
            marks([[(166, 176), (167, 188)], [(176, 174), (177, 190)], [(186, 175), (186, 190)],
                   [(195, 178), (193, 188)], [(172, 216), (171, 224)], [(183, 217), (183, 224)],
                   [(192, 215), (194, 220)]], 1.25, FINE),
        ])
    if emotion == "smug":
        return "".join([
            path("M137 185C159 196 181 186 209 176C193 203 160 211 137 185Z"),
            path("M144 188Q172 192 201 181Q179 201 151 193Z", CREAM),
            marks([[(157, 190), (159, 196)], [(169, 189), (170, 197)], [(181, 187), (182, 193)],
                   [(191, 184), (191, 190)]], 1.2, FINE),
        ])
    arc = [(142, 190), (153, 186), (174, 186), (195, 192)] if emotion == "anger" else [
        (136, 185), (153, 190), (172, 189), (187, 184), (202, 185)]
    return marks([arc, [(155, 198), (175, 199), (189, 196)]], 3, INK, 0.95)


def ken_head(emotion="neutral"):
    shocked = emotion == "shock"
    jaw = ("C234 213 213 241 183 246 C151 250 133 229 113 222" if shocked else
           "C237 199 215 227 187 231 C158 238 135 222 113 219")
    outer = ("M95 79C122 58 188 60 211 80C224 93 226 105 225 123"
             "C235 129 247 149 241 163C253 174 245 194 237 198" + jaw +
             "C91 214 76 198 75 179C59 174 52 157 60 143C63 134 70 131 76 135"
             "C72 115 77 97 95 79Z")
    inner_jaw = ("C231 212 211 237 182 242 C153 246 135 226 114 218" if shocked else
                 "C234 197 213 223 186 227 C158 234 136 218 114 215")
    inner = ("M97 82C123 62 186 64 209 83C221 95 222 106 221 124"
             "C231 132 242 150 237 163C248 175 242 190 233 196" + inner_jaw +
             "C91 209 79 196 79 176C64 171 56 156 64 144C67 136 72 137 81 141"
             "C76 115 81 99 97 82Z")
    return "".join([
        outline(outer), path(inner, SKIN),
        path("M80 139C93 117 108 103 133 95C156 86 185 88 214 102C204 84 190 75 167 74"
             "C119 69 90 82 82 111Z", SKIN_DARK),
        path("M78 153C89 159 100 155 104 147C110 150 116 160 116 172C120 191 132 205 157 217"
             "C136 214 120 219 105 211C86 205 77 190 79 176C68 174 62 165 62 158Z", SKIN_DARK),
        path("M168 213C197 214 222 201 235 189" +
             ("C230 215 215 239 180 242Q158 248 135 229Z" if shocked else
              "C225 213 207 224 186 227Q163 235 145 221Z"), SKIN_DARK),
        path("M108 148Q124 127 142 133Q151 138 144 149Q128 155 108 148Z", SKIN_LIT),
        path("M205 150Q226 139 237 154Q241 166 228 170Q213 169 205 150Z", SKIN_LIT),
        path("M84 113Q104 107 112 101C111 121 107 134 112 149L102 155L101 164L94 160L91 169"
             "L86 151L80 151L78 134Z"),
        path("M69 144C76 141 84 148 80 157Q74 153 74 166C67 163 65 152 69 144Z", SKIN_LIT),
        eyes_for_ken(emotion),
        marks([[(124, 129), (140, 135), (155, 132)], [(181, 133), (190, 136), (202, 133)],
               [(117, 134), (126, 141), (139, 143)], [(185, 142), (194, 145), (207, 143)]], 1.5),
        path("M169 116Q162 129 163 136C148 139 146 151 156 157C164 163 180 154 189 157"
             "C196 155 195 147 190 143Q179 126 177 119Z", SKIN_LIT),
        marks([[(169, 117), (164, 130), (164, 138), (153, 143), (153, 151), (161, 156)],
               [(166, 154), (173, 150), (179, 153), (188, 152)],
               [(139, 156), (126, 172), (128, 182)], [(197, 156), (209, 170), (213, 183)],
               [(217, 188), (209, 203), (193, 213), (173, 218), (149, 216)]], 2.4),
        mouth_for_ken(emotion),
        stipple(122, 166, 8, 13, 10, 1), stipple(224, 175, 9, 15, 17, 2),
        stipple(153, 210, 24, 5, 13, 3),
        outline("M75 112C73 94 82 65 105 52C133 32 173 38 193 48C214 55 221 75 219 94"
             "C239 92 265 85 274 91C274 100 251 106 225 111C190 115 156 99 124 105Q96 110 75 112Z"),
        path("M79 107C77 93 87 68 108 55C133 36 172 42 192 51C211 58 219 77 215 96"
             "C236 96 260 90 269 93C262 99 247 103 223 107C190 110 163 97 126 100Z", GOLD),
        path("M81 101Q107 77 149 77Q181 78 218 90L215 97C240 96 258 91 269 93"
             "C249 107 222 111 195 106C161 103 145 96 117 102L79 108Z", "#94634a"),
        path("M118 57C138 46 162 47 174 55L170 70L125 69Z", CREAM),
        marks([[(130, 64), (144, 60), (159, 62)], [(112, 55), (97, 73), (92, 90)],
               [(186, 53), (199, 71), (205, 85)], [(88, 107), (119, 96), (151, 94), (179, 100)],
               [(200, 103), (225, 103), (248, 98), (269, 94)]], 1.65),
        stipple(104, 83, 12, 16, 13, 4), stipple(194, 84, 15, 7, 14, 5),
    ])


def ken():
    return "".join([
        outline("M30 326C36 273 49 251 75 236Q106 221 119 206L204 203Q230 220 262 236"
             "C297 251 311 278 317 326Z"),
        path("M34 326C40 275 54 253 78 240Q110 223 121 211L201 207Q229 224 260 240"
             "C294 255 307 281 313 326Z", BLUE),
        path("M100 228Q115 216 123 204L203 202Q211 218 223 225L187 270L158 258L123 265Z", SKIN_DARK),
        path("M34 326C40 272 55 254 75 242Q100 247 112 268L130 326Z", BLUE_DARK),
        path("M233 229Q266 236 289 261L312 326H262L238 280L197 268Z", BLUE_LIT),
        path("M81 237L112 217C119 230 134 248 163 260L133 286L116 272Z"),
        path("M86 237L112 222C123 242 137 252 157 260L133 281L119 268Z", LAV),
        path("M165 260C182 250 204 235 209 220L244 237L221 280L200 288Z"),
        path("M170 261C189 249 207 234 211 225L239 239L216 277L200 282Z", LAV),
        marks([[(164, 264), (169, 291), (174, 319)], [(79, 258), (77, 287), (82, 324)],
               [(246, 265), (250, 288), (254, 322)], [(92, 289), (110, 288), (129, 296)],
               [(216, 297), (234, 296), (245, 302)]], 2.15, INK, 0.88),
        stipple(56, 290, 12, 26, 20, 6, CREAM, 0.53), stipple(276, 278, 13, 16, 17, 7, CREAM, 0.54),
        stipple(198, 306, 12, 26, 14, 8, CREAM, 0.36),
        oval(168, 283, 3, 3, CREAM), oval(173, 307, 3, 3, CREAM),
        ken_head(),
    ])


def witness():
    return "".join([
        outline("M69 327C73 283 91 258 116 247L130 239L134 198L182 185L191 231"
             "Q206 244 224 247C253 259 265 288 272 327Z"),
        path("M73 327C77 285 95 262 118 251L133 243L137 200L178 189L188 235"
             "Q204 248 222 251C249 264 261 289 268 327Z", GOLD),
        path("M134 240L138 196L178 190L188 235L204 244L169 264Z", SKIN),
        path("M135 211L182 200L190 239L172 250L148 242Z", SKIN_DARK),
        path("M73 327Q82 272 116 254L152 266L139 327Z", "#95634c"),
        path("M185 265L221 252Q250 265 264 321L235 303L217 327H187Z", CREAM),
        path("M125 243L167 257L184 247L196 235Q201 240 210 245L185 281L165 270L148 281L117 251Z"),
        path("M122 250L125 246L168 261L186 250L197 239L205 246L184 275L164 266L148 276Z", LAV),
        marks([[(163, 272), (158, 303), (159, 327)], [(118, 286), (120, 303), (116, 323)],
               [(231, 277), (232, 300), (239, 321)]], 2.8, FINE),
        stipple(97, 290, 11, 18, 21, 21, CREAM, 0.55), stipple(134, 296, 12, 23, 17, 22),
        oval(162, 280, 2.8, 2.8, INK), oval(158, 309, 2.8, 2.8, INK),
        outline("M99 143C91 102 108 71 143 62C177 32 216 52 225 72C243 85 249 109 240 124"
             "C246 144 234 159 222 167L207 188Q219 209 185 227C168 246 144 223 125 221"
             "C103 227 84 208 97 188C86 169 87 155 99 143Z"),
        path("M102 144C95 104 112 74 145 66C179 37 213 56 222 76C239 88 245 110 236 125"
             "C241 143 230 156 219 164L203 188Q215 208 183 222C165 240 145 219 124 217"
             "C104 222 90 206 101 188C91 169 91 156 102 144Z", "#643a37"),
        path("M108 127Q113 85 155 76C175 51 207 54 224 80Q204 71 189 87C177 102 157 116 121 131"
             "L107 157Q95 152 108 127Z", "#95504a"),
        outline("M125 129C149 129 171 100 197 94C210 90 219 100 221 117L220 136"
             "C226 142 244 145 241 154L226 159C231 169 226 196 213 210C196 225 176 215 161 210"
             "C142 207 126 186 125 166C110 166 105 154 110 144C114 138 122 140 126 146Z"),
        path("M128 132C150 131 174 104 197 98C210 93 216 102 218 118L216 138"
             "C225 145 240 147 238 152L222 157C229 169 221 196 210 208C195 221 175 211 162 207"
             "C144 204 130 185 129 163C115 164 109 152 113 146C117 140 124 145 130 151Z", SKIN),
        path("M127 148C146 131 177 117 190 104Q208 95 214 108C199 112 179 124 171 141"
             "C163 165 145 174 147 193L133 179L130 161Q120 163 114 153Q114 147 120 148Z", SKIN_DARK),
        path("M187 160Q203 145 215 155Q225 163 215 169Q197 173 187 160Z", SKIN_LIT),
        path("M192 131Q202 120 217 130Q204 141 193 136Z", LAV),
        oval(208, 131, 4.5, 5),
        marks([[(190, 119), (201, 115), (213, 120)], [(191, 133), (204, 126), (218, 131)],
               [(192, 141), (205, 142), (213, 138)], [(208, 149), (214, 155), (222, 154)],
               [(197, 178), (208, 180), (219, 174)], [(202, 189), (210, 191), (214, 187)],
               [(142, 157), (139, 168), (144, 176)]], 2.4, INK, 0.94),
        marks([[(105, 104), (122, 84), (142, 80)], [(128, 118), (154, 101), (173, 84)],
               [(143, 86), (162, 69), (185, 65)], [(101, 176), (105, 195), (120, 206)],
               [(132, 199), (142, 213), (158, 220)]], 2, "#c57869", 0.8),
        oval(131, 170, 7.8, 8.5), oval(131, 170, 5.4, 6.2, GOLD),
        oval(129, 168, 1.4, 1.4, CREAM),
        stipple(204, 162, 13, 5, 14, 32), stipple(215, 198, 6, 6, 8, 33),
    ])


def shopkeeper():
    return "".join([
        outline("M45 326C50 295 65 261 93 249L127 234L127 202L206 202L210 233L253 250"
             "C280 263 291 297 296 326Z"),
        path("M49 326C54 295 70 264 96 253L131 238L132 206L203 206L206 237L251 254"
             "C276 266 287 298 292 326Z", CREAM),
        path("M134 202L203 202L208 234L168 257L126 240Z", SKIN_DARK),
        path("M49 326C57 291 76 261 101 251L132 238L144 263L115 290L119 326Z", BLUE_DARK),
        path("M204 235L253 253Q280 270 289 306L295 326H207L215 287L183 264Z", BLUE),
        path("M122 239L145 250L163 251L152 276L133 269L115 252Z"),
        path("M119 251L123 242L145 253L158 254L150 272L135 266Z", LAV),
        path("M166 251L202 233L212 247L188 276L179 269Z"),
        path("M171 252L202 237L208 247L188 271L181 266Z", LAV),
        path("M156 275L176 273L181 326H148Z", "#c98e68"),
        marks([[(174, 274), (173, 299), (178, 325)], [(87, 267), (91, 291), (83, 323)],
               [(242, 262), (244, 285), (251, 322)], [(217, 292), (239, 296), (242, 314)]], 2.1),
        stipple(75, 297, 12, 17, 21, 41, LAV, 0.62), stipple(266, 299, 12, 18, 21, 42, LAV, 0.62),
        stipple(246, 278, 15, 13, 12, 43, LAV, 0.62),
        outline("M111 113C126 100 147 88 174 88C204 90 228 108 236 130C248 139 252 156 248 171"
             "C261 181 250 196 240 201C239 220 216 237 195 244C167 253 146 242 132 230"
             "C115 235 102 222 100 208C82 211 70 196 74 182C77 170 89 166 100 170C96 146 97 128 111 113Z"),
        path("M114 116C129 103 147 92 174 92C202 95 224 109 232 132C245 141 248 156 244 173"
             "C257 182 246 193 236 198C235 217 214 233 194 240C168 248 147 238 133 226"
             "C116 230 106 218 103 204C86 208 74 195 78 183C82 171 92 171 104 176C100 146 101 129 114 116Z", SKIN),
        path("M103 177C113 153 125 145 150 139C170 131 194 132 220 140L232 134Q220 107 174 98"
             "Q123 99 112 126Q102 150 103 177Z", SKIN_DARK),
        path("M81 184Q91 176 101 187Q113 188 115 200Q131 218 153 223Q186 243 215 224"
             "Q203 236 193 239Q156 249 134 226Q111 230 104 204Q86 208 81 193Z", SKIN_DARK),
        path("M151 162Q164 154 178 165Q168 177 154 174Z", LAV),
        path("M205 166Q216 157 230 168Q220 179 206 174Z", LAV),
        oval(168, 165, 4.8, 5.3), oval(220, 167, 4.1, 5),
        marks([[(150, 166), (164, 159), (179, 165)], [(205, 168), (217, 162), (230, 168)],
               [(150, 177), (165, 182), (179, 176)], [(208, 178), (218, 182), (230, 176)]], 2.6, INK, 0.94),
        path("M143 153L151 144L159 145L162 141L169 145L173 143L181 155L175 154L169 157Z", CREAM),
        path("M202 156L209 147L214 150L220 147L230 151L234 158L227 156L222 160Z", CREAM),
        path("M185 159Q178 170 179 179C172 180 168 187 176 194C183 199 195 197 204 193"
             "Q217 190 208 180Q197 176 194 161Z", SKIN_LIT),
        marks([[(185, 158), (180, 173), (179, 180), (172, 186), (179, 193), (190, 193)],
               [(193, 191), (201, 188), (209, 192)], [(151, 181), (143, 192), (146, 204)],
               [(216, 185), (227, 192), (226, 202)], [(157, 216), (179, 224), (198, 225), (214, 218)]], 2.1),
        path("M146 202C158 189 174 195 187 198C204 191 216 195 227 203L221 207L226 210L216 210L214 214"
             "L209 211L200 215L193 211L186 214L179 209L173 214L169 210L160 212L162 207L151 210L155 205Z", "#743d35"),
        stipple(138, 196, 9, 15, 17, 44), stipple(225, 212, 11, 11, 16, 45),
        outline("M91 120Q87 98 100 80L118 66L126 46C149 40 183 44 201 52L211 72L234 91"
             "C252 104 261 119 251 129C237 142 213 135 192 131C151 122 133 124 91 134Z"),
        path("M95 119Q90 99 104 82L121 69L129 50C149 44 181 48 198 55L207 74L231 94"
             "C246 106 256 119 248 126C236 137 214 131 192 127C151 118 131 121 95 130Z", BLUE_DARK),
        path("M102 85L124 68L130 52C152 49 183 53 195 58L207 78L232 93Q249 105 251 117"
             "C219 113 200 102 171 102C140 104 122 112 94 116Z", BLUE),
        path("M120 75Q154 69 196 79L207 84L212 94Q160 88 112 96Z", GOLD),
        marks([[(98, 121), (133, 111), (164, 109), (199, 113), (235, 123), (251, 123)],
               [(129, 54), (129, 61), (124, 69)], [(180, 54), (190, 60), (195, 69)]], 2.3),
        stipple(110, 104, 10, 5, 12, 46, LAV, 0.56), stipple(223, 108, 15, 7, 18, 47, LAV, 0.57),
    ])


def cast_card(x, identifier, title, detail, fill, drawing):
    y, width, height = 801, 488, 410
    return "".join([
        rect(x, y, width, height, "#d6c4a7"),
        rect(x + 1, y + 1, width - 2, height - 2, CREAM),
        rect(x + 1, y + 1, width - 2, 330, fill),
        group([
            path("M0 328V173L503 23V134L0 308Z", CREAM, 0.29),
            path("M0 328H488V231L0 318Z", BLUE_DARK, 0.11),
            oval(243, 310, 168, 19, BLUE_DARK, 0.19),
            group([drawing()], "translate(434 -34) scale(-1.21 1.21)" if identifier == 2
                  else "translate(54 -34) scale(1.21)"),
        ], f"translate({x} {y})", f'clip-path="url(#card-{identifier})"'),
        label(x + 20, y + 363, title, 27, INK, "Georgia", 700),
        label(x + 21, y + 391, detail, 15, TEXT_SOFT),
    ])


def render_board():
    width, height = 1640, 1550
    cast_x = (64, 576, 1088)
    clips = [f'<clipPath id="card-{index}"><rect width="488" height="331"/></clipPath>'
             for index in range(3)]
    clips.append('<clipPath id="street-mask"><rect width="1512" height="490"/></clipPath>')
    clips.append('<clipPath id="expression-mask"><rect width="135" height="115"/></clipPath>')
    board = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        "<title>The Broken Window on Main Street — design sheet</title>",
        "<desc>Original illustrated Main Street scene, three character designs, five expressions, and five production colors.</desc>",
        "<defs>", *clips,
        '<filter id="thin-outline"><feMorphology operator="erode" radius="0.8"/></filter>',
        "</defs>",
        rect(0, 0, width, height, PAPER),
        rect(64, 52, 1512, 2, INK),
        label(65, 84, "DESIGN SHEET  /  10-SECOND ANIMATION TEST", 16, FINE, "Courier New", 700, 1.25),
        label(1290, 84, "SKIDMORE, MISSOURI  /  1981", 15, FINE, "Courier New", 700, 0.9),
        label(62, 168, "The Broken Window on Main Street", 74, INK, "Georgia", 700, -3.0),
        rect(64, 201, 1512, 490, INK),
        group([draw_street()], "translate(64 201)", 'clip-path="url(#street-mask)"'),
        rect(84, 639, 307, 33, INK, 0.89),
        label(98, 661, "MAIN STREET  /  LATE-MORNING LIGHT", 13, CREAM, "Courier New", 700, 0.8),
        label(64, 722, "Brick storefronts, an ochre pickup, and hard cobalt shadows.", 19, TEXT_SOFT),
        label(64, 776, "CAST", 17, FINE, "Courier New", 700, 2.2),
        rect(135, 769, 1441, 1, "#c3ab93"),
        cast_card(cast_x[0], 0, "Ken Rex McElroy", "Broad jaw, heavy sideburns, work cap", "#b4b1d0", ken),
        cast_card(cast_x[1], 1, "Window witness", "Lean neck, waved hair, gold earring", "#db9b87", witness),
        cast_card(cast_x[2], 2, "Shopkeeper", "Low cap, pale brows, wide moustache", "#b4a584", shopkeeper),
        label(64, 1263, "MCELROY  /  EXPRESSIONS", 17, FINE, "Courier New", 700, 1.55),
        label(901, 1263, "LOCKED PALETTE", 17, FINE, "Courier New", 700, 1.55),
        rect(64, 1276, 778, 1, "#c3ab93"),
        rect(901, 1276, 675, 1, "#c3ab93"),
    ]
    for index, name in enumerate(("Neutral", "Blink", "Anger", "Smug", "Shock")):
        x, y = 64 + 155 * index, 1294
        board.append(rect(x, y, 135, 115, LAV))
        board.append(group([group([ken_head(name.lower())], "translate(-15 -12) scale(.53)")],
                           f"translate({x} {y})", 'clip-path="url(#expression-mask)"'))
        board.append(label(x, 1434, name, 16, INK))
    for index, (name, color) in enumerate((
        ("Cobalt", BLUE), ("Salmon", SKIN), ("Lilac", LAV), ("Cream", CREAM), ("Workwear gold", GOLD),
    )):
        x = 901 + index * 137
        board.extend([rect(x, 1294, 122, 77, "#c7af95"), rect(x + 1, 1295, 120, 75, color),
                      label(x, 1396, name, 15), label(x, 1419, color.upper(), 14, TEXT_SOFT, "Courier New")])
    board += [
        label(901, 1461, "Sepia ink  #170B08   /   Caption yellow  #FFE21A", 14, TEXT_SOFT, "Courier New"),
        rect(64, 1490, 1512, 1, "#c3ab93"),
        label(64, 1520, "The witness and shopkeeper are fictional composite designs.", 15, TEXT_SOFT),
        label(1394, 1520, "DESIGN DRAFT V001", 14, FINE, "Courier New", 700, 0.85),
        "</svg>",
    ]
    return "".join(board)


if __name__ == "__main__":
    output = Path(argv[1]) if len(argv) > 1 else Path(__file__).with_name("skidmore-design-v001.svg")
    output.write_text(render_board(), encoding="utf-8")
