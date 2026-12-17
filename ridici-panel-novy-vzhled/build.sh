#!/bin/sh
# Zkompiluje zdrojáky do souborů, které načítá prohlížeč (React z CDN, žádný bundler).
# Potřebuje esbuild: npm i -g esbuild   Spouštěj: sh build.sh
set -e
cd "$(dirname "$0")"
esbuild src/panel.jsx --jsx-factory=React.createElement --jsx-fragment=React.Fragment --target=es2020 --minify --charset=utf8 --outfile=panel.js
echo "Hotovo: panel.js"
esbuild src/resell.jsx --format=iife --jsx-factory=React.createElement --jsx-fragment=React.Fragment --target=es2020 --charset=utf8 \
  --banner:js="// Resell tracker pro Řídicí panel R.P. Vygenerováno ze src/resell.jsx, ruční úpravy dělej tam." --outfile=resell.js
echo "Hotovo: resell.js"
echo "Nezapomeň v sw.js zvýšit VERZE."
