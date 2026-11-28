# Árboles 1DAW

Programa para Windows que organiza el curso 1.º DAW: árboles visuales de carpetas y documentos, tableros de trabajo por módulo y conexión con Claude.

**Descarga:** https://jesuspgdev.github.io/arboles-1daw/

## Estructura

| Ruta | Contenido |
|---|---|
| `src/index.html` | Interfaz completa (la misma que la versión web dentro de Claude) |
| `app/native.js` | Puente que guarda los datos como archivos `.json` en `Documentos/Arboles 1DAW/datos` |
| `main.js`, `preload.js` | Proceso principal de Electron, acceso a archivos, clave de API cifrada y actualizaciones |
| `scripts/prepare.js` | Genera `app/index.html` con fuentes locales y el puente nativo |
| `docs/` | Web de descarga (GitHub Pages) |
| `.github/workflows/release.yml` | Compila el instalador en Windows y lo publica en Releases al subir una etiqueta `v*` |

## Desarrollo

```bash
npm install
npm start          # abre la app
npm run dist       # genera dist/Arboles-1DAW-Setup.exe (en Windows)
```

## Publicar una versión

```bash
npm version patch          # sube la versión en package.json y crea la etiqueta
git push --follow-tags     # GitHub Actions compila y publica el .exe
```

Las copias instaladas detectan la versión nueva y se actualizan al cerrarse.

## Datos

`Documentos\Arboles 1DAW\datos`:

- `trees/<id>.json` estructura de cada árbol; `trees/<id>/files/<nodo>.json` contenido de cada documento.
- `boards/<módulo>.json` tablero de cada módulo.
- `settings/app.json` apariencia y columnas.
- `inbox/<id>.json` peticiones para Claude.

Si otro programa (o Claude) modifica estos archivos con la app abierta, los cambios aparecen al momento.
