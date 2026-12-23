# Guía de Publicación en la Nube: Supabase + Netlify + PWA

Esta guía explica paso a paso cómo activar la base de datos centralizada en la nube (**Supabase PostgreSQL + Auth + Realtime**) y publicar **SILVEN TRADING** en **Netlify** sin depender de ninguna computadora local.

---

## 1. Arquitectura Cloud (100% Serverless y Persistente)

- **Frontend PWA (React 19 + Vite 8):** compilado en `dist/` y distribuido globalmente por **Netlify CDN** con HTTPS automático.
- **API Serverless (`/api/*`):** ejecutada en **Netlify Functions** (`netlify/functions/api.ts`), validando JWT de Supabase Auth, rol de administrador, PIN de 4 dígitos, claves de idempotencia y auditoría.
- **Base de Datos y Tiempo Real:** **Supabase PostgreSQL** con tipos decimales financieros (`NUMERIC`), fechas UTC (`TIMESTAMPTZ`), **Row Level Security (RLS)** en todas las tablas, funciones RPC atómicas con bloqueo de filas (`FOR UPDATE`) y **Supabase Realtime** para sincronización bidireccional instantánea entre dispositivos.

---

## 2. Paso 1 — Crear y Configurar Supabase

1. Ingresá a [supabase.com](https://supabase.com) → **Start your project** → **New project**.
2. Completá:
   - **Name:** `silven-trading`
   - **Database Password:** generá una contraseña fuerte y guardala en tu gestor de contraseñas.
   - **Region:** elegí la más cercana a Argentina (ej. **South America (São Paulo) — `sa-east-1`**).
3. Hacé clic en **Create new project** y esperá 1–2 minutos a que termine de inicializarse.
4. **Deshabilitar el registro público (obligatorio por seguridad):**
   - Menú izquierdo → **Authentication → Sign In / Providers** (o **Settings → User Signups**).
   - Desactivá **Allow new users to sign up** → **Save**.
   - De este modo, solo el administrador desde **Administración → Agregar inversor** puede crear cuentas.
5. **Ejecutar las migraciones SQL:**
   - Menú izquierdo → **SQL Editor → New query**.
   - Copiá y ejecutá el contenido completo de `supabase/migrations/001_initial_schema.sql` → botón **Run**.
   - Abrí una segunda consulta (**New query**), copiá y ejecutá `supabase/migrations/002_atomic_financial_rpcs.sql` → botón **Run**.
6. **Obtener las credenciales:**
   - Menú izquierdo → **Project Settings → API**:
     - Copiá **Project URL** (`https://xxxx.supabase.co`).
     - Copiá **anon / public** key.
     - Copiá **service_role** key (**secreta — nunca la pongas en GitHub ni con prefijo `VITE_`**).

---

## 3. Paso 2 — Migrar los Datos Existentes a la Nube (Sin Duplicados ni Pérdidas)

En tu computadora, creá un archivo `.env` local (está excluido en `.gitignore`) con tus claves reales de Supabase:

```env
SUPABASE_URL="https://TU-PROYECTO.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="TU_SERVICE_ROLE_KEY"
MIGRATION_TEMP_PASSWORD="UNA_CLAVE_TEMPORAL_SEGURA_MIN_8"
```

Luego ejecutá en la carpeta `SILVEN-TRADING`:

```bash
npm run migrate:supabase -- --create-auth-users
```

Este script:
1. Genera automáticamente una copia de seguridad verificada de `data/silven.db` en `backups/`.
2. Crea/vincula las cuentas en **Supabase Auth** por correo electrónico.
3. Migra de forma idempotente (`UPSERT`) configuraciones, PIN hasheado, inversores, aportes, retiros, resultados, asignaciones, cierres, movimientos, valuaciones, libro SILVEN, operaciones, notificaciones y registro de auditoría.

*(Tras migrar, cada usuario puede definir su clave personal desde "Recuperar contraseña" en la pantalla de inicio).*

---

## 4. Paso 3 — Configurar Variables de Entorno en Netlify

1. Ingresá a [app.netlify.com](https://app.netlify.com) y abrí tu sitio vinculado a `veniergn/SILVEN-TRADING`.
2. Andá a **Site configuration → Environment variables → Add a variable** y cargá estas **6 variables**:

| Variable | Valor | Alcance |
|---|---|---|
| `SUPABASE_URL` | `https://TU-PROYECTO.supabase.co` | Functions / Build |
| `VITE_SUPABASE_URL` | `https://TU-PROYECTO.supabase.co` | Build (Frontend) |
| `SUPABASE_ANON_KEY` | Clave `anon` de Supabase | Functions |
| `VITE_SUPABASE_ANON_KEY` | Clave `anon` de Supabase | Build (Frontend) |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave `service_role` de Supabase | **Solo Functions (Marcar como Secret)** |
| `ADMIN_CONTROL_PIN` | Tu PIN numérico de 4 dígitos | **Solo Functions (Marcar como Secret)** |

3. En **Supabase → Authentication → URL Configuration**:
   - **Site URL:** colocá tu URL HTTPS de Netlify (ej. `https://silven-trading.netlify.app`).
   - **Redirect URLs:** agregá `https://silven-trading.netlify.app/**` para que funcionen los enlaces de recuperación de contraseña.
4. En **Netlify → Deploys → Trigger deploy → Clear cache and deploy site**.
5. Verificá `https://tu-sitio.netlify.app/api/health` → debe responder `{"ok":true,"mode":"supabase",...}`.

---

## 5. Copias de Seguridad y Restauración

- **Backup en la nube (JSON con verificación SHA-256):**
  ```bash
  npm run backup:supabase
  ```
- **Restauración verificada en la nube:**
  ```bash
  npm run restore:supabase -- backups/supabase-backup-AAAA-MM-DD_HH-MM-SS.json
  ```
- **Backup / Restauración local SQLite:**
  ```bash
  npm run backup:db
  npm run restore:db -- backups/silven-backup-AAAA-MM-DD_HH-MM-SS.db
  ```
- Adicionalmente, activá los **Daily Backups / Point-in-Time Recovery** desde el panel de Supabase (**Project Settings → Database → Backups**).

---

## 6. Distribución e Instalación PWA para Cada Socio

1. Creá cada cuenta desde **Configuración → Administración → Agregar inversor** (el servidor la da de alta en Supabase Auth + PostgreSQL automáticamente).
2. Compartí el enlace HTTPS de Netlify y sus credenciales iniciales por canal privado.
3. **Android (Chrome/Edge):** abrir el enlace → tocar el botón flotante azul **Instalar app** → confirmar instalación nativa.
4. **iPhone (Safari):** abrir el enlace en Safari → tocar **Instalar app** → seguir **Compartir → Agregar a pantalla de inicio → Agregar**.
5. Para actualizar datos manualmente desde el celular, deslizar el dedo hacia abajo desde la parte superior (**Pull-to-Refresh**); en computadoras, usar el botón circular de actualización junto al indicador verde **Sincronizado**.
