"""Generate Idea Capture icons with PIL (no SVG tooling needed).
Concept: dark rounded tile + orange corner-bracket marquee (select an area)
+ green record dot (capture/dictate). Reads clearly down to 16px.
Brand: green #4DC47A, orange #F5A623, dark #0A0A0A."""

from PIL import Image, ImageDraw

GREEN = (77, 196, 122, 255)
ORANGE = (245, 166, 35, 255)
DARK = (10, 10, 10, 255)
DARK2 = (28, 28, 28, 255)


def render(size):
    s = size * 8  # supersample
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # rounded tile background
    pad = int(s * 0.04)
    r = int(s * 0.22)
    d.rounded_rectangle([pad, pad, s - pad, s - pad], radius=r, fill=DARK,
                        outline=GREEN, width=max(2, int(s * 0.018)))

    # orange corner-bracket marquee (4 L shapes)
    m = int(s * 0.26)          # margin of marquee from tile edge
    L = int(s * 0.16)          # arm length
    t = max(3, int(s * 0.045)) # stroke thickness
    a, b = m, s - m
    corners = [
        (a, a, 1, 1),   # top-left
        (b, a, -1, 1),  # top-right
        (a, b, 1, -1),  # bottom-left
        (b, b, -1, -1), # bottom-right
    ]
    for cx, cy, dx, dy in corners:
        # horizontal arm
        d.rounded_rectangle(
            sorted([cx, cx + dx * L]) + [None, None] if False else
            [min(cx, cx + dx * L), cy - t // 2, max(cx, cx + dx * L), cy + t // 2],
            radius=t // 2, fill=ORANGE)
        # vertical arm
        d.rounded_rectangle(
            [cx - t // 2, min(cy, cy + dy * L), cx + t // 2, max(cy, cy + dy * L)],
            radius=t // 2, fill=ORANGE)

    # green record / dictate dot in the centre
    dot = int(s * 0.115)
    cx = cy = s // 2
    d.ellipse([cx - dot, cy - dot, cx + dot, cy + dot], fill=GREEN)
    d.ellipse([cx - dot, cy - dot, cx + dot, cy + dot], outline=DARK2,
              width=max(2, int(s * 0.012)))

    return img.resize((size, size), Image.LANCZOS)


for sz in (16, 32, 48, 128):
    render(sz).save(f"icons/icon{sz}.png")
render(512).save("icons/icon512.png")  # for the store / release banner
print("icons written")
