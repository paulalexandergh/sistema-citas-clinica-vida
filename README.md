# Sistema de Citas Médicas — Clínica Vida

Proyecto demostrativo completo para aprender desarrollo, base de datos, publicación y pruebas de software.

## Tecnologías
- HTML, CSS y JavaScript (frontend).
- Supabase: PostgreSQL, Auth y Row Level Security.
- Vercel: publicación web.

## Funcionalidades
### Paciente
- Registro e inicio de sesión.
- Consulta de especialidades y médicos.
- Reserva de citas en horarios de 30 minutos.
- Consulta de sus propias citas.
- Cancelación de citas confirmadas.

### Administrador
- Consulta de todas las citas.
- Resumen de citas totales, de hoy y confirmadas.
- Cambio de estado: confirmada, atendida o cancelada.
- Registro de médicos y especialidades.

## Parte 1 — Crear el proyecto en Supabase
1. Entra en https://supabase.com/ y crea una cuenta.
2. Selecciona **New project**.
3. Nombre sugerido: `sistema-citas-clinica-vida`.
4. Elige una contraseña segura para la base de datos y guárdala.
5. Selecciona una región cercana a Perú si está disponible.
6. Espera a que termine la creación.

## Parte 2 — Crear las tablas
1. En tu proyecto Supabase, abre **SQL Editor**.
2. Selecciona **New query**.
3. Abre el archivo `supabase.sql` de esta carpeta, copia todo su contenido y pégalo en el editor.
4. Pulsa **Run**.
5. Revisa que la consulta termine sin errores. En **Table Editor** deben aparecer `profiles`, `services`, `doctors` y `appointments`.

El script crea datos iniciales para tres especialidades y cuatro médicos.

## Parte 3 — Obtener las credenciales públicas
1. En Supabase abre **Project Settings → API** (en algunas versiones aparece como **API Keys**).
2. Copia el **Project URL**.
3. Copia la clave pública **anon / publishable**.
4. Abre `app.js` y reemplaza:
   - `PEGA_AQUI_TU_PROJECT_URL`
   - `PEGA_AQUI_TU_ANON_PUBLIC_KEY`
5. Guarda el archivo.

**Seguridad:** la clave pública anon/publishable está diseñada para estar en el frontend cuando RLS está bien configurado. Nunca pongas en `app.js` la `service_role` o una clave secreta.

## Parte 4 — Probar localmente
La forma sencilla:
1. Abre la carpeta en Visual Studio Code.
2. Si tienes la extensión Live Server, haz clic derecho en `index.html` y elige **Open with Live Server**.
3. Se abrirá una dirección local, por ejemplo `http://127.0.0.1:5500`.
4. Registra un usuario con tu correo y una contraseña de al menos 8 caracteres.
5. Si Supabase exige confirmación de correo, abre el mensaje y confirma la cuenta.
6. Inicia sesión y prueba reservar una cita.

También puedes publicar directamente en Vercel sin instalar un servidor local.

## Parte 5 — Crear un administrador
1. Primero regístrate en la aplicación con el correo que usarás como administrador.
2. En Supabase abre **SQL Editor → New query**.
3. Ejecuta este SQL, sustituyendo el correo:
```sql
update public.profiles
set role = 'admin'
where id = (
  select id from auth.users where email = 'tu-correo@ejemplo.com'
);
```
4. Cierra sesión en la aplicación e inicia nuevamente. Debe aparecer el panel de administrador.

No existe un formulario público para elegir el rol administrador. Esto es intencional.

## Parte 6 — Publicar en Vercel
Opción recomendada: GitHub + Vercel.
1. Crea una cuenta en https://github.com/ si no tienes una.
2. Crea un repositorio nuevo, por ejemplo `sistema-citas-medicas`.
3. Sube los archivos `index.html`, `styles.css` y `app.js`. Puedes incluir también `supabase.sql` y `README.md` para conservar la documentación.
4. Entra en https://vercel.com/ e inicia sesión con GitHub.
5. Selecciona **Add New → Project** y elige el repositorio.
6. Como es un sitio HTML estático, no necesitas framework ni comando de build. Si Vercel solicita configuración, deja el preset en **Other**, Build Command vacío y Output Directory como `.`.
7. Pulsa **Deploy**.
8. Vercel generará una URL similar a `https://sistema-citas-medicas.vercel.app`.

Cada vez que subas cambios al repositorio, Vercel podrá publicar una nueva versión automáticamente.

## Parte 7 — Pruebas funcionales sugeridas
1. Un paciente se registra e inicia sesión.
2. Un paciente reserva una cita para un médico y horario disponible.
3. El paciente consulta su lista de citas.
4. El paciente cancela una cita confirmada.
5. Un segundo paciente intenta reservar el mismo médico, fecha y hora: el sistema debe rechazar la reserva.
6. Un paciente intenta consultar citas de otro paciente: no debe poder hacerlo.
7. Un usuario paciente intenta abrir operaciones administrativas: Supabase debe bloquear las operaciones.
8. Un administrador registra un médico y una especialidad.
9. Un administrador cambia el estado de una cita.
10. Se intenta reservar una fecha pasada: el sistema debe rechazarla.

## Notas y límites de esta versión
- Es un prototipo educativo, no un sistema clínico listo para producción.
- No almacena historias clínicas, diagnósticos ni datos médicos sensibles.
- Los horarios son bloques fijos de 30 minutos y la disponibilidad se calcula a partir de las reservas existentes.
- No hay integración con correo/SMS para recordatorios.
- Para un despliegue real se necesitarían políticas de privacidad, revisión de seguridad, validación adicional de horarios, monitoreo, copias de seguridad y controles operativos.
- El proyecto usa datos ficticios. No cargues información real de pacientes.

## Archivos
- `index.html`: estructura de la aplicación.
- `styles.css`: diseño adaptable a computadora y móvil.
- `app.js`: lógica y conexión con Supabase.
- `supabase.sql`: tablas, funciones, políticas de seguridad y datos iniciales.
