"use strict";

import {TableDefinition, TableContext} from "./types-principal";

import {fecha, añoEnBaseAFecha} from "./table-fechas"
import {sector} from "./table-sectores"
import {idper} from "./table-personas"
import {cod_nov} from "./table-cod_novedades"

import { politicaNovedades } from "./table-novedades_registradas";

export const sqlEnvolventeDesdeHastaDeNovedadVigente = `(
with novedades_fecha AS(
  SELECT 
      p.idper, nv.fichadas, nv.annio, nv.trabajable, nv.detalles, f.dds, f.laborable, nv.horas, nv.cod_presencialidad,
      COALESCE(nv.fecha, f.fecha) as fecha,  
      CASE
        WHEN cod_nov is null and (f.dds in (6,0) or laborable = false) then '¡FERIADO O FIN DE SEMANA!' --'888'
        WHEN cod_nov is null then '¡FECHA FUTURA SIN NOVEDAD!' --'999'
        ELSE cod_nov
      END AS cod_nov
  FROM annios INNER JOIN fechas f on f.annio = annios.annio
    INNER JOIN (SELECT DISTINCT idper, annio FROM novedades_vigentes) p on p.annio = annios.annio
    LEFT JOIN novedades_vigentes nv ON f.fecha = nv.fecha AND p.idper = nv.idper    
),
novedades_vigentes_con_marca_de_cambio_de_cod_nov AS(
  select *,
      CASE 
        WHEN nv.cod_nov = LAG(nv.cod_nov) OVER (PARTITION BY nv.idper ORDER BY nv.fecha) THEN 0
        ELSE 1
      END AS hubo_cambio_cod_nov
    from novedades_fecha nv
    where cod_nov <> '¡FERIADO O FIN DE SEMANA!' --'888'
  ),
  novedades_vigentes_identificando_tiras_cod_nov_iguales AS (
    select *,
      sum(hubo_cambio_cod_nov) OVER (PARTITION BY idper order by fecha) AS numero_tira_cod_nov_iguales
    from novedades_vigentes_con_marca_de_cambio_de_cod_nov
  ),
  novedades_vigentes_desde_hasta AS (
  select *, 
      MIN(ncg.fecha) OVER (PARTITION BY ncg.idper, ncg.numero_tira_cod_nov_iguales) AS mismo_cod_nov_desde,
      MAX(ncg.fecha) OVER (PARTITION BY ncg.idper, ncg.numero_tira_cod_nov_iguales) AS mismo_cod_nov_hasta,
      COUNT(ncg.fecha) OVER (PARTITION BY ncg.idper, ncg.numero_tira_cod_nov_iguales) AS habiles
    from novedades_vigentes_identificando_tiras_cod_nov_iguales ncg
    order by ncg.idper, ncg.numero_tira_cod_nov_iguales
  )
  select *, 
      mismo_cod_nov_hasta - mismo_cod_nov_desde + 1 as corridos
    from novedades_vigentes_desde_hasta
)`

export function novedades_vigentes(context: TableContext): TableDefinition {
    return {
        name:'novedades_vigentes',
        elementName:'novedad',
        editable:context.forDump,
        fields: [
            {...idper, editable: false },
            fecha,
            {name: 'ddsn'     , typeName: 'text'   , inTable:false, serverSide:true, editable:false },
            {name: 'cod_nov'  , typeName: 'text'   ,                                    },
            {name: 'ficha'    , typeName: 'text'   ,                                    },
            {name: 'fichadas' , typeName: 'time_multirange', title:'hora de entrada y salida'},
            /* campos redundantes que reflejan el estado del personas al momento de obtener la novedad */
            {name: 'sector'   , typeName: 'text'   ,                                    },
            /* campos automáticos */
            añoEnBaseAFecha                                                              ,
            {name: 'trabajable' , typeName: 'boolean', description: 'si es un día que debe trabajar según su horario (normalmente día hábil, no feriado)' },
            {name: 'detalles'   , typeName: 'text'   ,                                    },
            {name: 'cod_nov_ini', typeName: 'text'   , description: 'código de novedad inicial obtenida por disposición, resolución o en función de las características de la persona'},
            {name: 'horas'      , typeName:'interval', description: 'cantidad de horas trabajadas calculadas por las fichadas (cuando corresponde)'},
            {name: 'cod_presencialidad', typeName: 'text', description: 'código de novedad que quedó tapado por el código de las fichadas (sin fichadas, única fichada, etc)'},
        ],
        primaryKey: [idper.name, fecha.name],
        foreignKeys: [
            {references:'personas'     , fields: [idper.name]},
            {references:'fechas'       , fields: [fecha.name]},
            {references:'sectores'     , fields: [sector.name], onDelete:'set null'},
            {references:'cod_novedades', fields: [cod_nov.name]},
            {references:'cod_novedades', fields: [{source:'cod_nov_ini', target:cod_nov.name}], alias:'cnb'},
            {references:'cod_novedades', fields: [{source:'cod_presencialidad', target:cod_nov.name}], alias:'cnf'},
        ],
        sql: {
            fields: {
                ddsn:{ expr:`case extract(dow from novedades_vigentes.fecha) when 0 then 'domingo' when 1 then 'lunes' when 2 then 'martes' when 3 then 'miércoles' when 4 then 'jueves'when 5 then 'viernes' when 6 then 'sábado' end`},
            },
            skipEnance: true, 
            policies: politicaNovedades('novedades_vigentes','fecha'),
        },
        hiddenColumns: [añoEnBaseAFecha.name]
    };
}
