# Guía de Publicación en Netlify y Configuración de Backend Persistente

## 1. Diagnóstico Arquitectónico

- **Frontend (React 19 + Vite 8 + PWA):** 100% estático una vez compilado (`npm run build` → `dist/`). **Totalmente compatible con Netlify**, con HTTPS automático, CDN global, Service Worker e instalación PWA en Android, iPhone y escritorio.
- **Backend (`server.ts` Express + SQLite `node:sqlite` + sesiones persistentes):**
  - **Por qué NO debe correr SQLite ni archivos JSON en Netlify Functions:** las funciones serverless de Netlify son efímeras y sin estado; cualquier archivo escrito en disco local se pierde entre invocaciones o despliegues.
  - **Arquitectura recomendada para producción:**
    1. **Netlify** aloja la PWA (`dist/`) con despliegue automático desde la rama `main` de GitHub.
    2. **Backend externo persistente** (Render con disco persistente mediante `render.yaml`, o Railway / Fly.io / VPS) aloja `server.ts` con almacenamiento persistente (`/var/data/silven.db`) y backups periódicos. Para escalar a múltiples instancias en el futuro, se recomienda migrar la capa de `server/db.ts` a PostgreSQL gestionado (Neon / Supabase / Render Postgres).

---

## 2. Paso 1 — Publicar el Backend Persistente (Render)

1. Ingresá a [render.com](https://render.com) → **New → Blueprint** y conectá el repositorio `https://github.com/veniergn/SILVEN-TRADING.git`.
2. Render detectará automáticamente `render.yaml` (incluye el disco persistente `/var/data` y el healthcheck `/api/health`).
3. Cargá las variables de entorno privadas en el panel de Render (nunca en GitHub):
   - `NODE_ENV`: `production`
   - `DB_PATH`: `/var/data/silven.db`
   - `SESSION_SECRET`: generado automáticamente (mínimo 32 caracteres aleatorios)
   - `CORS_ORIGIN`: URL final de tu sitio en Netlify (ej. `https://silven-trading.netlify.app`)
   - `ADMIN_CONTROL_PIN`: tu PIN numérico de 4 dígitos para el panel **Administración**
   - `INITIAL_ADMIN_EMAIL`: correo de la cuenta administradora (solo para base de datos nueva)
   - `INITIAL_ADMIN_PASSWORD`: contraseña segura (mínimo 8 caracteres, solo para base de datos nueva)
   - `INITIAL_ADMIN_NAME`: `Administrador`
4. Verificá que el backend responda `{"ok":true,"service":"silven-trading-api",...}` en `https://<tu-backend>.onrender.com/api/health`.

---

## 3. Paso 2 — Publicar la PWA en Netlify

1. Ingresá a [app.netlify.com](https://app.netlify.com) → **Add new site → Import an existing project → GitHub**.
2. Seleccioná el repositorio `veniergn/SILVEN-TRADING` y la rama `main`.
3. Netlify leerá automáticamente `netlify.toml`:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
4. En **Site configuration → Environment variables**, agregá:
   - `VITE_API_BASE_URL` = `https://<tu-backend>.onrender.com`
   *(Alternativamente, si preferís proxy same-origin en `/api/*`, dejá `VITE_API_BASE_URL` vacío y descomentá el bloque `[[redirects]]` de `/api/*` en `netlify.toml` con tu URL de backend).*
5. Hacé clic en **Deploy site**. Netlify activará HTTPS (Let's Encrypt) y desplegará automáticamente cada vez que publiques cambios en `main`.
6. Copiá la URL final HTTPS de Netlify y asegurate de colocarla exactamente en `CORS_ORIGIN` en el backend (sin barra final).

---

## 4. Paso 3 — Copias de Seguridad de la Base de Datos

Para generar un respaldo consistente y verificado (`VACUUM INTO` + `PRAGMA integrity_check`) en cualquier momento:

```bash
npm run backup:db
```

El respaldo se guarda en `backups/` (excluido en `.gitignore`). En producción, programá un cron diario que ejecute `npm run backup:db` hacia almacenamiento cifrado externo (S3 / Google Cloud Storage / Backblaze B2).

---

## 5. Paso 4 — Alta y Envío de Enlace a Cada Inversor

1. Iniciá sesión con la cuenta administradora, abrí **Configuración → Administración** e ingresá tu PIN de 4 dígitos.
2. Usá **Agregar inversor** para crear una cuenta individual con su correo, capital inicial, categoría (`Inversor externo` con 60% por defecto o acuerdo individual) y una contraseña privada inicial (mínimo 8 caracteres).
3. Compartí con cada inversor por canal privado:
   - El enlace HTTPS de Netlify (ej. `https://silven-trading.netlify.app`).
   - Su correo registrado y contraseña privada.
4. **Instalación en el celular del inversor:**
   - **Android (Chrome / Edge):** al abrir el enlace, tocar el botón flotante azul **Instalar app** (esquina inferior derecha) y confirmar el diálogo nativo del navegador.
   - **iPhone (Safari):** abrir el enlace en Safari, tocar el botón flotante **Instalar app** para ver la guía visual, luego tocar **Compartir → Agregar a pantalla de inicio → Agregar**.
   - Una vez instalada, la app abre en pantalla completa (`standalone`) con el ícono oficial de SILVEN TRADING y oculta automáticamente el botón de instalación.
