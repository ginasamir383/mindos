#!/bin/bash
# Overwrite the client-side root redirect with a static, no-JS-friendly redirect page.
cat > out/index.html <<'HTML'
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=/mindos/ar/">
<title>MINDOS</title>
<link rel="canonical" href="/mindos/ar/">
<script>
  var l = (navigator.language || "").toLowerCase();
  location.replace("/mindos/" + (l.startsWith("ar") ? "ar" : "en") + "/");
</script>
</head>
<body style="background:#0a0e27;color:#e2e8f0;font-family:sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
<p>MINDOS &mdash; <a style="color:#8b5cf6" href="/mindos/ar/">تابع إلى MINDOS</a></p>
</body>
</html>
HTML
echo "static root redirect written"
