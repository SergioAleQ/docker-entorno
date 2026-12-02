# Guía técnica: entorno controlado con Docker, Docker Compose y WSL2

**Universidad del Valle – Sede Tuluá · Ingeniería de Sistemas**
Servicios: Nginx · Node.js (Express) · PostgreSQL · pgAdmin 4 · Jupyter Lab · Monitor de recursos (Python/Flask)

> Cada paso indica: **Qué** se hace, **Por qué**, **Resultado esperado** y **Cómo verificar**.
> Las salidas de ejemplo pueden variar en versiones y fechas.

---

## 1. Conceptos básicos

| Concepto | Explicación |
|---|---|
| Imagen | Plantilla de solo lectura (sistema de archivos + configuración) |
| Contenedor | Instancia en ejecución de una imagen, aislada del resto |
| Dockerfile | Receta para construir una imagen propia |
| Volumen | Almacenamiento persistente que sobrevive al borrado del contenedor |
| Red Docker | Red virtual que conecta contenedores y les da DNS por nombre de servicio |
| Docker Compose | Herramienta para definir y levantar varios contenedores con un solo archivo YAML |

---

## 2. Requisitos previos

### 2.1 Instalar WSL2 con Ubuntu (en Windows)

**Qué:** instalar el subsistema de Linux. **Por qué:** Docker Engine corre sobre el kernel de Linux; WSL2 lo proporciona dentro de Windows. 

Abre **PowerShell como administrador**:

```powershell
wsl --install -d Ubuntu
```
Reinicia el equipo si lo pide y crea tu usuario y contraseña de Linux al abrir Ubuntu.

**Verificar:**
```powershell
wsl -l -v
```
Salida esperada:
```
  NAME      STATE     VERSION
* Ubuntu    Running   2
```
La columna VERSION debe ser **2**. Si dice 1: `wsl --set-version Ubuntu 2`.

### 2.2 Activar systemd en WSL (para usar `systemctl`)

**Qué/Por qué:** el taller usa `sudo systemctl start docker`, que requiere systemd.

En Ubuntu:
```bash
sudo tee /etc/wsl.conf > /dev/null <<'EOT'
[boot]
systemd=true
EOT
```
En PowerShell: `wsl --shutdown` y vuelve a abrir Ubuntu.

**Verificar:** `systemctl is-system-running` → `running` (o `degraded`, aceptable).

### 2.3 Actualizar Ubuntu e instalar Git

```bash
sudo apt update && sudo apt upgrade -y     # actualiza índice de paquetes y paquetes instalados
sudo apt install -y git curl ca-certificates
git --version
```
Salida: `git version 2.43.0` (o similar).

### 2.4 Instalar Docker Engine y Docker Compose (repositorio oficial)

**Qué:** instalar Docker desde el repositorio oficial de Docker. **Por qué:** los paquetes de Ubuntu suelen estar desactualizados.

```bash
# 1) Clave GPG oficial (para verificar la autenticidad de los paquetes)
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc

# 2) Agregar el repositorio a APT
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# 3) Instalar Docker Engine, CLI, containerd, Buildx y el plugin Compose v2
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

### 2.5 Iniciar el servicio y configurar permisos

```bash
sudo systemctl start docker            # inicia el demonio (comando pedido en el taller)
sudo systemctl enable docker           # opcional: arranca automáticamente
sudo usermod -aG docker $USER          # permite usar docker sin sudo
newgrp docker                          # aplica el grupo en la sesión actual
```

### 2.6 Verificar versiones

```bash
docker --version
docker compose version
docker run --rm hello-world
docker ps
```
Salida esperada:
```
Docker version 27.x.x, build ...
Docker Compose version v2.x.x
Hello from Docker!
CONTAINER ID   IMAGE   COMMAND   CREATED   STATUS   PORTS   NAMES      <- vacío si no hay contenedores
```

### 2.7 Errores comunes (instalación)

| Error | Causa | Solución |
|---|---|---|
| `Cannot connect to the Docker daemon` | Servicio detenido | `sudo systemctl start docker` |
| `permission denied ... docker.sock` | Usuario fuera del grupo `docker` | `sudo usermod -aG docker $USER` y reabrir la terminal |
| `System has not been booted with systemd` | systemd desactivado | Ver sección 2.2 |
| `wsl --install` no funciona | Virtualización desactivada | Activar virtualización (VT-x/SVM) en la BIOS |

---

## 3. Estructura del proyecto

```
docker-entorno/
├── docker-compose.yml        # orquesta los 6 servicios
├── .env / .env.example       # variables de entorno (el .env NO se sube a GitHub)
├── .gitignore
├── nginx/        (Dockerfile, default.conf, html/index.html)
├── node-api/     (Dockerfile, package.json, server.js)
├── db/           (init.sql)
├── monitor/      (Dockerfile, requirements.txt, app.py, static/index.html)
├── jupyter/      (Dockerfile, notebooks/)
└── docs/capturas/
```
Crear la carpeta base (si empiezas desde cero):
```bash
mkdir -p ~/docker-entorno && cd ~/docker-entorno
mkdir -p nginx/html node-api monitor/static jupyter/notebooks db docs/capturas
```
> **Buena práctica:** trabaja dentro del sistema de archivos de Linux (`~/`), **no** en `/mnt/c/...`; es mucho más rápido.

**Arquitectura:**

```
Navegador ──► :8080 Nginx ──┬─► /api/      → api (Node.js :3000) ──► db (PostgreSQL :5432)
                            └─► /monitor/  → monitor (Flask :5000)
Navegador ──► :5050 pgAdmin ──────────────────────────────────────► db
Navegador ──► :8888 Jupyter Lab ──────────────────────────────────► db
(todos en la red Docker "red_entorno")
```

---

## 4. Conceptos del entorno Docker

### 4.1 Dockerfile
Receta para construir una imagen. Ejemplo (`node-api/Dockerfile`):
```dockerfile
FROM node:20-alpine          # imagen base ligera con Node 20
WORKDIR /app                 # carpeta de trabajo dentro del contenedor
COPY package*.json ./        # se copia primero para aprovechar la caché de capas
RUN npm install --omit=dev   # instala dependencias al construir la imagen
COPY . .                     # copia el código
EXPOSE 3000                  # documenta el puerto (no lo publica)
CMD ["node", "server.js"]    # comando de arranque
```
### 4.2 Variables de entorno con `.env`
Compose lee automáticamente `.env` y sustituye `${VARIABLE}` en el YAML. Así no se escriben contraseñas en el `docker-compose.yml`.
```bash
cp .env.example .env
nano .env        # cambia contraseñas y token
```
### 4.3 Redes
Compose crea la red `red_entorno`. Dentro de ella, un contenedor alcanza a otro **por el nombre del servicio** (`db`, `api`, `monitor`), sin usar IPs.
### 4.4 Puertos
Formato `"PUERTO_ANFITRIÓN:PUERTO_CONTENEDOR"`, p. ej. `"8080:80"`. Solo lo publicado es accesible desde el navegador de Windows. Entre contenedores no hace falta publicar puertos.
### 4.5 Volúmenes
`pgdata` y `pgadmin_data` guardan datos fuera del ciclo de vida del contenedor.

---

## 5. Configuración de cada servicio

> Los archivos completos están en el repositorio; aquí se explica lo esencial.

### 5.1 Nginx (servidor web)
- `nginx/default.conf`: sirve la página estática en `/` y actúa como **proxy inverso** hacia `/api/` (Node) y `/monitor/` (Python).
- `nginx/html/index.html`: página de prueba con la **tabla de integrantes del grupo** → *edítala con los nombres y códigos reales*.

**Verificar:** abre http://localhost:8080 — debe verse la página con los integrantes.
```bash
curl -I http://localhost:8080      # HTTP/1.1 200 OK
```

### 5.2 Node.js + Express
- `GET /status` → JSON de prueba. 
- `GET /db-test` → ejecuta `SELECT NOW(), version()` en PostgreSQL.
- `GET /integrantes` → lee la tabla creada por `init.sql`.

**Verificar:**
```bash
curl http://localhost:3000/status
# {"servicio":"api-node","estado":"ok","hora":"2026-11-27T15:00:00.000Z","node":"v20.x"}
curl http://localhost:3000/db-test
# {"conexion":"exitosa","hora":"...","version":"PostgreSQL 16.x ..."}
```

### 5.3 PostgreSQL
- Imagen oficial `postgres:16`. Las variables `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` crean usuario, contraseña y base de datos en el **primer arranque**.
- `db/init.sql` se monta en `/docker-entrypoint-initdb.d/` y se ejecuta una sola vez.
- **Persistencia:** el volumen `pgdata` guarda `/var/lib/postgresql/data`.
- `healthcheck` con `pg_isready` evita que la API arranque antes que la BD (`depends_on: condition: service_healthy`).

**Verificar:**
```bash
docker exec -it db_postgres psql -U admin -d entorno_db -c "SELECT * FROM integrantes;"
```
```
 id |    nombre    | codigo  |             rol
----+--------------+---------+------------------------------
  1 | Integrante 1 | 0000000 | Infraestructura Docker
```
**Probar persistencia:** `docker compose down` (sin `-v`) y `docker compose up -d`; los datos siguen allí.

> ⚠️ Si cambias `POSTGRES_PASSWORD` **después** del primer arranque, no surte efecto porque el volumen ya existe. Solución: `docker compose down -v` (borra los datos).

### 5.4 pgAdmin 4
- Acceso: http://localhost:5050 con `PGADMIN_EMAIL` / `PGADMIN_PASSWORD` (el correo debe tener formato válido, p. ej. `admin@admin.com`).
- **Registrar el servidor:** clic derecho en *Servers → Register → Server…*
  - *General → Name:* `postgres-docker`
  - *Connection → Host name/address:* **`db`** (NO `localhost`: dentro de la red Docker el host es el nombre del servicio)
  - *Port:* `5432` · *Maintenance database:* `entorno_db` · *Username/Password:* los del `.env`
- **Validar:** al guardar debe aparecer el servidor conectado y las tablas en *Databases → entorno_db → Schemas → public → Tables*.

### 5.5 Jupyter Lab
- Imagen propia (`jupyter/Dockerfile`) basada en `quay.io/jupyter/minimal-notebook` con `psycopg2`, `pandas`, `sqlalchemy`.
- Acceso: http://localhost:8888 → ingresa el token `JUPYTER_TOKEN` del `.env`.
- Los notebooks se guardan en `jupyter/notebooks/` (volumen compartido con el anfitrión).
- **Ejecutar:** abre `work/conexion_postgres.ipynb` y ejecuta las celdas (Shift+Enter). Debe mostrarse un DataFrame con los integrantes.

### 5.6 Aplicación de monitoreo (Python/Flask) — requisito 2
- Backend: `monitor/app.py` usa **psutil** y expone `/api/metrics` (JSON) con CPU, RAM, swap, disco, red, uptime, carga y procesos principales.
- Frontend: `monitor/static/index.html` (HTML + JS puro) con barras de colores y gráfica de CPU, actualizada cada 2 s.
- El contenedor monta `/proc:/host/proc:ro` y define `HOST_PROC` para que psutil mida la **máquina WSL2 anfitriona** y no solo el contenedor.
- Acceso: http://localhost:5000 o http://localhost:8080/monitor/

**Verificar:** `curl http://localhost:5000/api/metrics`. Para ver que reacciona, genera carga:
```bash
docker run --rm -it alpine sh -c "yes > /dev/null"     # Ctrl+C para detener
```

---

## 6. Levantar todo el entorno

```bash
cd ~/docker-entorno
sudo systemctl start docker
docker compose config -q          # valida el YAML (sin salida = correcto)
docker compose up -d --build      # construye imágenes y arranca en segundo plano
docker compose ps
```
Salida esperada:
```
NAME             IMAGE                  STATUS                  PORTS
api_node         entorno-uv-api         Up                      0.0.0.0:3000->3000/tcp
db_postgres      postgres:16            Up (healthy)            0.0.0.0:5432->5432/tcp
jupyterlab       entorno-uv-jupyter     Up                      0.0.0.0:8888->8888/tcp
monitor_python   entorno-uv-monitor     Up                      0.0.0.0:5000->5000/tcp
pgadmin          dpage/pgadmin4         Up                      0.0.0.0:5050->80/tcp
web_nginx        entorno-uv-web         Up                      0.0.0.0:8080->80/tcp
```
| Servicio | URL |
|---|---|
| Web (Nginx) | http://localhost:8080 |
| Monitor | http://localhost:8080/monitor/ |
| API | http://localhost:8080/api/status |
| pgAdmin | http://localhost:5050 |
| Jupyter Lab | http://localhost:8888 |

---

## 7. Administración del entorno

| Comando | Qué hace | Ejemplo |
|---|---|---|
| `docker ps` | Lista contenedores en ejecución (`-a` incluye detenidos) | `docker ps -a` |
| `docker logs` | Muestra la salida de un contenedor | `docker logs -f --tail 50 api_node` |
| `docker exec -it` | Abre una terminal dentro de un contenedor | `docker exec -it api_node sh` |
| `docker network ls` | Lista redes | `docker network inspect entorno-uv_red_entorno` |
| `docker volume ls` | Lista volúmenes | `docker volume inspect entorno-uv_pgdata` |
| `docker compose up -d` | Crea/arranca los servicios | `docker compose up -d --build` |
| `docker compose down` | Detiene y elimina contenedores y red (los volúmenes se conservan) | `docker compose down -v` borra también volúmenes |

**Ejemplos prácticos**
```bash
# Reinicio de servicios
docker compose restart api
docker compose restart                   # todos

# Inspección
docker inspect db_postgres --format '{{.State.Status}} {{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'
docker stats --no-stream                 # consumo de CPU/RAM por contenedor

# Conectividad entre servicios (desde api hacia db y monitor)
docker exec -it api_node sh -c "ping -c 2 db"
docker exec -it api_node sh -c "wget -qO- http://monitor:5000/api/metrics | head -c 200"

# Administración básica del sistema
free -h ; df -h ; uptime ; top -bn1 | head -5
docker system df                         # espacio usado por Docker
docker system prune -f                   # limpia recursos sin usar
```

---

## 8. Errores comunes

| Síntoma | Causa | Solución |
|---|---|---|
| `port is already allocated` | Puerto ocupado en el anfitrión | Cambia el puerto en `.env` y `docker compose up -d` |
| `variable is not set` / valores vacíos | Falta el archivo `.env` | `cp .env.example .env` |
| La API devuelve `conexion: fallida` | BD aún no lista o credenciales distintas al volumen | `docker compose logs db`; si cambiaste credenciales: `docker compose down -v` |
| pgAdmin no conecta con `localhost` | Dentro de Docker `localhost` es el propio contenedor | Usa host `db` |
| pgAdmin: *email address is not valid* | Correo con dominio no válido | Usa p. ej. `admin@admin.com` |
| Jupyter pide token | Es el comportamiento normal | Usa `JUPYTER_TOKEN` del `.env` |
| `502 Bad Gateway` en Nginx | Servicio `api` o `monitor` caído | `docker compose ps` y `docker compose logs api` |
| Monitor sin datos del anfitrión | Falta el montaje `/proc` | Revisa `volumes` y `HOST_PROC` en `docker-compose.yml` |
| Windows no abre `localhost:PUERTO` | Red/WSL | `wsl --shutdown`, reabrir Ubuntu, `sudo systemctl start docker` |

---

## 9. Buenas prácticas

- No subas `.env` ni contraseñas a GitHub (`.gitignore`); comparte `.env.example`.
- Usa imágenes con versión fija (`postgres:16`) en lugar de `latest` cuando sea posible.
- Usa `.dockerignore` y imágenes `alpine`/`slim` para reducir tamaño.
- Un proceso por contenedor; persistencia con volúmenes.
- No expongas PostgreSQL a Internet; en producción, publica solo lo necesario.
- Revisa los logs antes de reiniciar a ciegas.

---

## 10. Publicación en GitHub

1. **Configurar Git (una vez):**
```bash
git config --global user.name  "Tu Nombre"
git config --global user.email "tu_correo@ejemplo.com"
```
2. **Crear el repositorio vacío** en https://github.com/new (sin README, sin .gitignore) con el nombre `docker-entorno`.
3. **Inicializar y subir:**
```bash
cd ~/docker-entorno
git init -b main
git add .
git status                       # confirma que .env NO aparece
git commit -m "Entorno Docker: Nginx, Node, PostgreSQL, pgAdmin, Jupyter y monitor"
git remote add origin https://github.com/TU_USUARIO/docker-entorno.git
git push -u origin main
```
GitHub no acepta contraseña: usa un **Personal Access Token** (Settings → Developer settings → Tokens) o `gh auth login`.
4. **Evidencias:** guarda capturas en `docs/capturas/` y enlázalas en el README con `![texto](docs/capturas/nombre.png)`. Capturas sugeridas: `docker --version` y `docker compose version`, `docker ps`, cada servicio en el navegador, pgAdmin con el servidor registrado, notebook ejecutado y el monitor.
5. **Subir esta guía:** el archivo `GUIA.md` ya queda en el repositorio.
```bash
git add docs GUIA.md README.md
git commit -m "Agrega capturas y guía"
git push
```
