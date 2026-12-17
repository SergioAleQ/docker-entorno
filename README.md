# Entorno de desarrollo con contenedores (Docker + WSL2)

Universidad del Valle · Sede Tuluá · Ingeniería de Sistemas

## Descripción del proyecto
Entorno controlado con Docker Compose que integra un servidor web, una API Node.js, una base de datos PostgreSQL, pgAdmin 4, Jupyter Lab y una **aplicación web de monitoreo de recursos del sistema** (backend Python/Flask + frontend HTML/JS).

**Integrantes:**
- Sergio Alejandro Quintero Bolivar — 2559869
- Juan Camilo Garcia Solarte — 2559819

## Arquitectura del entorno
```
Navegador ─► :8080 Nginx ─┬─► /api/     → Node.js (Express) ─► PostgreSQL
                          └─► /monitor/ → Flask + psutil
Navegador ─► :5050 pgAdmin ─► PostgreSQL
Navegador ─► :8888 Jupyter Lab ─► PostgreSQL
```
| Servicio | Contenedor | Puerto | Imagen |
|---|---|---|---|
| Nginx | web_nginx | 8080 | build ./nginx |
| API Node.js | api_node | 3000 | build ./node-api |
| PostgreSQL | db_postgres | 5432 | postgres:16 |
| pgAdmin 4 | pgadmin | 5050 | dpage/pgadmin4 |
| Jupyter Lab | jupyterlab | 8888 | build ./jupyter |
| Monitor | monitor_python | 5000 | build ./monitor |

Red Docker: `red_entorno` · Volúmenes: `pgdata`, `pgadmin_data`.

## Requisitos previos
- Windows 10/11 con **WSL2** y Ubuntu
- Docker Engine + Docker Compose v2 + Git (instalados en Ubuntu)
- Detalle completo en [GUIA.md](GUIA.md)

## Instalación
```bash
git clone https://github.com/TU_USUARIO/docker-entorno.git
cd docker-entorno
cp .env.example .env          # edita contraseñas y token
sudo systemctl start docker
docker compose up -d --build
docker compose ps
```
Accesos: http://localhost:8080 · http://localhost:8080/monitor/ · http://localhost:5050 · http://localhost:8888

pgAdmin: registrar servidor con host **`db`**, puerto 5432 y credenciales del `.env`.

## Comandos utilizados
```bash
docker --version && docker compose version
sudo systemctl start docker
docker ps
docker logs -f api_node
docker exec -it db_postgres psql -U admin -d entorno_db
docker network ls
docker volume ls
docker compose up -d --build
docker compose down
```

## Capturas de pantalla
_(agregar en `docs/capturas/` y enlazar aquí)_
- ![Versiones](docs/capturas/versiones.png)
- ![docker ps](docs/capturas/docker-ps.png)
- ![Web](docs/capturas/web.png)
- ![Monitor](docs/capturas/monitor.png)
- ![pgAdmin](docs/capturas/pgadmin.png)
- ![Jupyter](docs/capturas/jupyter.png)

## Documentación
Guía paso a paso: [GUIA.md](GUIA.md)

## Mini-proyecto de Sistemas Operativos: Stress App
Aplicación Next.js que genera carga sobre el servidor y PostgreSQL. Ver [stress-app/README.md](stress-app/README.md).
