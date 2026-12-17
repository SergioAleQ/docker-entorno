# Stress App — Servidor de aplicaciones bajo estrés

Aplicación Next.js 14 (App Router + TypeScript) que genera carga controlada sobre el servidor web (Node.js) y sobre PostgreSQL, para el mini-proyecto de Sistemas Operativos (Univalle Tuluá).

## Mecanismos de estrés

| Mecanismo | Qué hace | Recurso que satura | Dónde se observa |
|---|---|---|---|
| **HTTP Flood** | N workers piden en bucle `/api/ping`, que calcula SHA-256 de forma síncrona | CPU y event loop de Node.js | `htop` (proceso `node`), `docker stats stress_app`, latencia en el dashboard |
| **Query Flood** | N conexiones ejecutan un SELECT con 3 JOINs, `GROUP BY` y `percentile_cont` sobre 600 mil filas **sin índices** | CPU de `postgres` | `htop` (procesos `postgres`), `pg_stat_activity` (state = active) |
| **Insert Flood** | N conexiones insertan lotes de filas de ~250 bytes | Escritura al WAL / disco | `iostat -xz`, `vmstat` (columna `wa`), `docker stats` (Block I/O) |
| **Lock Contention** | N transacciones hacen `UPDATE` a la misma fila y retienen el lock con `pg_sleep` | Espera por locks | `pg_stat_activity` (wait_event_type = Lock), `pg_locks WHERE NOT granted` |

El dashboard permite iniciar/detener cada mecanismo, configurar conexiones, duración, tamaño de lote y retención del lock, y muestra CPU%, RAM%, load average, latencia de la web y conexiones por estado en PostgreSQL.

## Instalación

Desde la raíz del repositorio `docker-entorno`:

1. Copia la carpeta `stress-app/` al repositorio.
2. Pega el contenido de `stress-app/compose-snippet.yml` dentro de `services:` en `docker-compose.yml` (no modifica los demás servicios).
3. Levanta solo el nuevo servicio:
   ```bash
   docker compose up -d --build stress-app
   docker compose ps
   ```
4. Abre http://localhost:3001

## Uso

1. Pulsa **Preparar datos de prueba** (crea las tablas `stress_*` y carga ~640 mil filas; tarda unos segundos).
2. Inicia uno o varios mecanismos con **▶ Iniciar** y observa las métricas.
3. Al terminar, **■ Detener todos** y **Vaciar stress_log** para liberar disco.

## Consultas de diagnóstico

```bash
docker exec -it db_postgres psql -U admin -d entorno_db -c "SELECT state, count(*) FROM pg_stat_activity GROUP BY state;"
docker exec -it db_postgres psql -U admin -d entorno_db -c "SELECT pid, relation::regclass, mode, granted FROM pg_locks WHERE NOT granted;"
```

## Estructura

```
stress-app/
├── Dockerfile               # build multi-etapa (standalone)
├── app/page.tsx             # dashboard
├── app/api/stress/route.ts  # iniciar/detener mecanismos
├── app/api/metrics/route.ts # CPU, RAM, pg_stat_activity
├── app/api/ping/route.ts    # endpoint que consume CPU
└── lib/engine.ts            # motor de estrés (workers, pools, esquema)
```

## Advertencia
Esta herramienta satura intencionalmente el equipo. Úsala solo en tu laboratorio y detén los mecanismos al terminar.
