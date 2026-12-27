# Respaldos de Viajes UGR (repositorio privado)

Copia automática semanal de la base de datos de la plataforma
[Viajes UGR](https://diego2377872.github.io/app_viaticos/).
La genera el workflow **"Respaldo semanal de la base de datos"** del repositorio `app_viaticos`,
todos los domingos a las 05:00 (hora de Paraguay). También se puede ejecutar a mano desde
*app_viaticos → Actions → Respaldo semanal de la base de datos → Run workflow*.

## Contenido

| Carpeta / archivo | Qué es |
|---|---|
| `ultimo/actividades1.csv` | Respaldo más reciente, listo para abrir en Excel |
| `ultimo/actividades1.json` | Respaldo más reciente, copia exacta de todas las columnas (para restaurar) |
| `ultimo/perfiles.json`, `ultimo/historial.json` | Usuarios e historial de cambios (desde la v4) |
| `AAAA-MM-DD/` | Respaldo de cada semana (se conservan todos) |
| `imagenes/` | Fotos/evidencias adjuntas a los registros |
| `RESUMEN.md` | Historial: fecha, cantidad de registros e imágenes de cada respaldo |

## Cómo restaurar

1. **Consultar datos:** descargar `ultimo/actividades1.csv` y abrirlo en Excel.
2. **Recuperar la base completa** (si el proyecto de Supabase se pierde):
   crear la tabla `actividades1` en el nuevo proyecto y, en el panel de Supabase,
   *Table Editor → actividades1 → Insert → Import data from CSV*, usando `actividades1.csv`.
3. **Recuperar imágenes:** subir el contenido de `imagenes/` al bucket `actividades-images`.

Este repositorio es **privado**: contiene montos, expedientes y observaciones. No hacerlo público.
