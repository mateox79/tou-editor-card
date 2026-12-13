# TOU Editor Card
[![Abrir en Home Assistant e instalar con HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=mateox79&repository=tou-editor-card&category=plugin)

Tabla compacta de **Tiempo de uso (Time of Use)** para inversores Deye / Sunsynk
(integración Solarman) con **edición directa**: escribes en la propia celda, sin abrir diálogos.

Compact **Time-of-Use** table for Deye / Sunsynk inverters with **in-place editing**.

| Red | Inicio | Fin | Pot (W) | Bat (%) |
|:---:|:------:|:---:|:-------:|:-------:|
| ☑ | `00:00` | 05:00 | `4500` | `100` |
| ☐ | `05:00` | 10:00 | `0` | `20` |

- Casilla **Red**: activa o desactiva la carga desde red de ese programa.
- **Inicio / Pot / Bat**: campos editables. Confirma con Enter o saliendo del campo. Escape cancela.
- **Fin** es el inicio del programa siguiente (solo lectura).
- El programa **en curso** aparece resaltado.
- Un desplegable arriba cambia el modo (Desactivado, Activado, Entre semana…).
- Los valores fuera de rango (según `min`/`max` de la entidad) se rechazan y se restauran.
- Español e inglés según el idioma de Home Assistant. Sin dependencias.

## Instalación


### HACS (recomendado)

[![Abrir en Home Assistant e instalar con HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=mateox79&repository=tou-editor-card&category=plugin)

Pulsa el botón, confirma en Home Assistant y pulsa **Descargar**. Después recarga el navegador.



### HACS (repositorio personalizado)

1. HACS → ⋮ → **Repositorios personalizados**.
2. Añade la URL de este repositorio con categoría **Dashboard** (Lovelace).
3. Instala **TOU Editor Card** y recarga el navegador.

### Manual

1. Copia `tou-editor-card.js` a `/config/www/`.
2. Ajustes → Paneles → ⋮ → **Recursos** → añade `/local/tou-editor-card.js` como **Módulo JavaScript**.

## Uso

```yaml
type: custom:tou-editor-card
prefix: inversor_deye
```

Con `prefix: inversor_deye` la tarjeta usa estas entidades (para cada programa `N` de 1 a 6):

| Función | Entidad |
|---|---|
| Modo | `select.inversor_deye_time_of_use` |
| Inicio | `time.inversor_deye_program_N_time` |
| Potencia | `number.inversor_deye_program_N_power` |
| Batería | `number.inversor_deye_program_N_soc` |
| Carga desde | `select.inversor_deye_program_N_charging` |

### Opciones

| Opción | Por defecto | Descripción |
|---|---|---|
| `prefix` | `inversor_deye` | Parte común del `entity_id` |
| `programs` | `6` | Número de programas (1–12) |
| `entity` | `select.<prefix>_time_of_use` | Entidad del modo |
| `title` | según idioma | Texto del título |
| `show_mode` | `true` | Muestra el desplegable de modo |
| `show_grid` | `true` | Muestra la columna Red |
| `highlight_active` | `true` | Resalta el programa en curso |
| `grid_option` | `Grid` | Opción de `select` que significa "red" |
| `generator_option` | `Generator` | Opción de generador |
| `both_option` | `Both` | Opción red + generador |
| `off_option` | `Disabled` | Opción sin carga |

La columna Red conserva el estado del generador si lo tienes
(`Grid ↔ Disabled`, `Both ↔ Generator`). Si no tienes generador nunca se llega a esos estados.

## Cómo funciona

La tarjeta llama a los servicios estándar `time.set_value`, `number.set_value` y
`select.select_option`. No usa iframes ni accede al token del usuario.

## Desarrollo

No hay paso de compilación: el archivo `tou-editor-card.js` es el que se instala.

## Licencia

MIT

