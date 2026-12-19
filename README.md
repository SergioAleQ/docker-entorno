# Entorno de desarrollo con contenedores y servidor bajo estrés

Universidad del Valle · Sede Tuluá · Ingeniería de Sistemas

**Integrantes:**
- Sergio Alejandro Quintero Bolivar — 2559869
- Juan Camilo Garcia Solarte — 2559819

## Descripción del proyecto

Este repositorio reúne dos trabajos sobre un mismo entorno Docker:

1. **Entorno de desarrollo con contenedores** (Docker Compose sobre WSL2): servidor web, API Node.js, PostgreSQL, pgAdmin 4, Jupyter Lab y una aplicación de monitoreo de recursos en Python.
2. **Mini-proyecto de Sistemas Operativos «Servidor de Aplicaciones Bajo Estrés»**: una aplicación Next.js 14 (`stress-app`) que genera carga sobre el servidor web y PostgreSQL, ejecutada junto a un notebook de entrenamiento de IA, para analizar la saturación de recursos con herramientas del SO.

La guía paso a paso del entorno está en [GUIA.md](GUIA.md) y la documentación de la aplicación de estrés en [stress-app/README.md](stress-app/README.md).

## Arquitectura del entorno

```
Navegador ─► :8080 Nginx ─┬─► /api/     → Node.js (Express) ─► PostgreSQL
                          └─► /monitor/ → Flask + psutil
Navegador ─► :3001 Stress App (Next.js) ─► PostgreSQL
Navegador ─► :5050 pgAdmin ─► PostgreSQL
Navegador ─► :8888 Jupyter Lab (PyTorch) ─► PostgreSQL
```

| Servicio | Contenedor | Puerto | Imagen |
|---|---|---|---|
| Nginx | web_nginx | 8080 | build ./nginx |
| API Node.js | api_node | 3000 | build ./node-api |
| PostgreSQL 16 | db_postgres | 5432 | postgres:16 |
| pgAdmin 4 | pgadmin | 5050 | dpage/pgadmin4 |
| Jupyter Lab + PyTorch | jupyterlab | 8888 | build ./jupyter |
| Monitor (Python) | monitor_python | 5000 | build ./monitor |
| Stress App (Next.js 14) | stress_app | 3001 | build ./stress-app |

Red Docker: `red_entorno` · Volúmenes: `pgdata`, `pgadmin_data`.

## Requisitos previos

- Windows 10/11 con **WSL2** y Ubuntu (systemd activado)
- Docker Engine, Docker Compose v2 y Git instalados en Ubuntu
- Para el mini-proyecto: al menos **8 GB de RAM libres** para WSL (en las pruebas se asignaron 10 GB con `.wslconfig`)
- Herramientas de monitoreo: `sudo apt install -y htop sysstat stress-ng`

## Instalación

```bash
git clone https://github.com/SergioAleQ/docker-entorno.git
cd docker-entorno
cp .env.example .env          # edita contraseñas y token
sudo systemctl start docker
docker compose up -d --build
docker compose ps
```

| Servicio | URL |
|---|---|
| Página web (integrantes) | http://localhost:8080 |
| Monitor del sistema (Python) | http://localhost:8080/monitor/ |
| **Stress App (dashboard)** | http://localhost:3001 |
| pgAdmin | http://localhost:5050 (host del servidor: `db`) |
| Jupyter Lab | http://localhost:8888 (token en `.env`) |

## Aplicación de estrés (stress-app)

Aplicación Next.js 14 (App Router + TypeScript) con un dashboard para iniciar, detener y configurar cuatro mecanismos de carga:

| Mecanismo | Recurso que satura | Dónde se observa |
|---|---|---|
| HTTP Flood | CPU / event loop de Node.js | `htop` (`next-server`), `docker stats stress_app`, latencia del dashboard |
| Query Flood | CPU de PostgreSQL | `htop` (`postgres`), `pg_stat_activity` |
| Insert Flood | Disco / WAL | `iostat -xz`, `vmstat` (columna `wa`), Block I/O en `docker stats` |
| Lock Contention | Espera por locks | `pg_stat_activity` (wait_event_type = Lock), `pg_locks` |

Primer uso: abrir http://localhost:3001 y pulsar **Preparar datos de prueba**. Después de usar Insert Flood, pulsar **Vaciar stress_log**.

> ⚠️ Esta herramienta satura intencionalmente el equipo. Úsala solo en laboratorio y detén los mecanismos al terminar.

## Notebook de entrenamiento de IA (Jupyter)

El contenedor `jupyterlab` incluye PyTorch (CPU) y `psutil`. El notebook `training_ai_model.ipynb` (provisto por el docente) se ejecuta desde `work/`.

- Se ajustó únicamente `IMG_SIZE = 1500` (según la RAM disponible) y se mantiene `BATCH_SIZE = 1`.
- La arquitectura del notebook no se modificó. Con el pooling de 32×32 el modelo tiene ~1.090 millones de parámetros (~4.4 GB); entrenado con Adam requiere ~17 GB, más que la RAM de WSL, por lo que el kernel termina por falta de memoria (OOM Killer). Este comportamiento se documentó como evidencia.
- Como carga sostenida de CPU se usó la sección 5 del notebook (`estres_cpu()`), repetida en un bucle.

## Cómo se ejecutó el experimento

Terminales: `htop` (T1), `watch -n1 'docker stats --no-stream'` (T2), `vmstat`/`iostat` (T3) y comandos (T4).

```bash
# Estado inicial
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
docker network ls
free -h && nproc && df -h /

# Tope de memoria al contenedor Jupyter durante la prueba del notebook
docker update --memory 8g --memory-swap 8g jupyterlab

# Ejecución simultánea (5 minutos): HTTP Flood + Query Flood + celda 5 del notebook
vmstat 2 60 | tee vmstat_estres.txt

# Optimización
docker top jupyterlab
sudo renice -n 10 -p <PID>
docker update --cpus 1.0 jupyterlab

# Restablecer el contenedor al terminar
docker compose up -d --force-recreate jupyter
```

Consultas de diagnóstico en PostgreSQL:

```sql
SELECT state, count(*) FROM pg_stat_activity GROUP BY state;
SELECT pid, now() - query_start AS duration, state, left(query, 80)
  FROM pg_stat_activity WHERE state != 'idle' ORDER BY duration DESC;
SELECT pid, relation::regclass, mode, granted FROM pg_locks WHERE NOT granted;
```

## Comandos utilizados

```bash
docker --version && docker compose version
sudo systemctl start docker
docker ps
docker logs -f stress_app
docker exec -it db_postgres psql -U admin -d entorno_db
docker network ls
docker volume ls
docker compose up -d --build
docker compose down
htop · vmstat 2 60 · iostat -xz 2 10 · docker stats · docker top
```

## Evidencias

- Archivos de texto con las salidas de las herramientas: [`evidencias/`](evidencias/) (`vmstat_estres.txt`, `iostat_insert.txt`, `pg_locks.txt`, `oom_dmesg.txt`, entre otros).
- Documentos entregables en [`entregables/`](entregables/): informe técnico en formato IEEE ([Informe_IEEE_Servidor_Bajo_Estres.docx](entregables/Informe_IEEE_Servidor_Bajo_Estres.docx)) y PDF de evidencias de monitoreo ([Evidencias_Monitoreo.pdf](entregables/Evidencias_Monitoreo.pdf)).
- Video de la ejecución (YouTube): _https://youtu.be/cz0nhs01Nc4_
- Capturas de pantalla etiquetadas: [`evidencias/capturas/`](evidencias/capturas/).

## Capturas de pantalla

**01. Sistema en reposo: htop, docker stats y dashboard**

![Sistema en reposo: htop, docker stats y dashboard](evidencias/capturas/01_idle_general.png)

**02. docker ps, docker network ls, free -h, nproc y df -h**

![docker ps, docker network ls, free -h, nproc y df -h](evidencias/capturas/02_idle_docker-ps-recursos.png)

**03. HTTP Flood: next-server en htop, docker stats y latencia de la web**

![HTTP Flood: next-server en htop, docker stats y latencia de la web](evidencias/capturas/03_http_flood.png)

**04. Query Flood: procesos postgres en htop y conexiones activas**

![Query Flood: procesos postgres en htop y conexiones activas](evidencias/capturas/04_query_flood.png)

**05. Insert Flood: iostat y Block I/O de db_postgres**

![Insert Flood: iostat y Block I/O de db_postgres](evidencias/capturas/05_insert_iostat.png)

**06. Lock Contention: pg_stat_activity y pg_locks con CPU baja**

![Lock Contention: pg_stat_activity y pg_locks con CPU baja](evidencias/capturas/06_lock_pg-locks.png)

**07. Notebook: salida de las celdas 1, 2 y 3**

![Notebook: salida de las celdas 1, 2 y 3](evidencias/capturas/07_notebook_celdas.png)

**08. Notebook: la memoria de jupyterlab llega a 7.37 GiB de 8 GiB**

![Notebook: la memoria de jupyterlab llega a 7.37 GiB de 8 GiB](evidencias/capturas/08_notebook_ram-tope.png)

**09. Notebook: el kernel muere por falta de memoria (OOM)**

![Notebook: el kernel muere por falta de memoria (OOM)](evidencias/capturas/09_notebook_kernel-muerto.png)

**10. Ejecución simultánea: vmstat y latencia de la web**

![Ejecución simultánea: vmstat y latencia de la web](evidencias/capturas/10_simul_vmstat.png)

**11. Ejecución simultánea: next-server, postgres y python3 en htop**

![Ejecución simultánea: next-server, postgres y python3 en htop](evidencias/capturas/11_simul_htop.png)

**12. Optimización: renice, límite de CPU y menor concurrencia**

![Optimización: renice, límite de CPU y menor concurrencia](evidencias/capturas/12_optim_resultado.png)

**13. Recuperación: el sistema vuelve al reposo**

![Recuperación: el sistema vuelve al reposo](evidencias/capturas/13_recup_reposo.png)

## Estructura del repositorio

```
docker-entorno/
├── docker-compose.yml
├── .env.example
├── nginx/  node-api/  db/  monitor/  jupyter/
├── stress-app/          # Next.js 14 (mini-proyecto SO)
├── evidencias/          # .txt y capturas de la sesión de estrés
├── GUIA.md
└── README.md
```
