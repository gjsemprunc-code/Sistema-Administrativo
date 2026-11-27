import pathlib
src = pathlib.Path(__file__).parent / "src"
css = (src / "style.css").read_text()
js = "\n".join((src / f).read_text() for f in ["core.js", "shell.js", "super.js", "pos.js", "pay.js", "admin.js", "admin2.js", "extras.js", "reports.js", "feat.js", "boot.js"])
html = f"""<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Caja Clara</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">
<style>
{css}
</style>
</head>
<body>
<div id="root"></div>
<div class="ov" id="ov" hidden><div class="sheet" id="sheet" role="dialog" aria-modal="true"></div></div>
<div class="toast" id="toast" role="status"></div>
<script>
{{
{js}
}}
</script>
</body>
</html>
"""
out = pathlib.Path(__file__).parent / "caja-clara.html"
out.write_text(html)
print("ok", out, len(html))
