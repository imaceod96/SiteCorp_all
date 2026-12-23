import type { EntityChapter } from "./entity-manual-types"

export const ENTITY_CHAPTERS_9_TO_14: EntityChapter[] = [
  {
    number: 9,
    id: "cap-9",
    title: "Vacaciones",
    summary: "Cálculo mensual del saldo acumulado, registro de períodos de descanso e historial individual.",
    guides: [
      {
        id: "9.1",
        numberLabel: "9.1",
        title: "Entender el saldo",
        where: "Menú > Vacaciones",
        purpose: "Conocer los días disponibles, el próximo devengo mensual y la regla de descuento.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/09-01_vacaciones_482efdab.jpg",
                alt: "Pantalla principal de Vacaciones con tarjetas resumen y filtros",
                caption: "Tarjetas resumen [1], buscador [2], filtros [3], tabla [4] y botón Registrar vacaciones [5].",
              },
              {
                src: "/assets/aistudio/09-02_vacaciones_calculo_36ba30f4.jpg",
                alt: "Columnas de saldo de vacaciones y explicación del cálculo",
                caption: "Columnas de saldo [1], aviso Sin horario [2] y bloque de explicación del cálculo [3].",
              },
            ],
          },
          {
            type: "paragraph",
            text: "Las tarjetas [1] resumen la situación de la entidad. Busque a una persona [2] o filtre [3]. Cada fila [4] muestra estas columnas [1]:",
          },
          {
            type: "table",
            headers: ["Columna", "Qué significa"],
            rows: [
              ["**Saldo disponible**", "Días que puede tomar hoy"],
              ["**Próximo devengo**", "Días que sumará en la próxima acumulación mensual"],
              ["**Saldo proyectado**", "Los dos anteriores sumados"],
              ["**Estado**", "Normal, próximo al límite o en el límite"],
              ["**Próximas vacaciones**", "El siguiente período registrado"],
            ],
          },
          {
            type: "paragraph",
            text: "**Cómo se calcula** [3]. Los días se acumulan cada mes según el horario del puesto. Un período gasta los días naturales menos los domingos. El máximo acumulable es de 24 días.",
          },
          {
            type: "paragraph",
            text: "Ejemplo: del lunes 4 al domingo 10 de enero de 2027 hay 7 días naturales y 1 domingo. Se descuentan 6 días.",
          },
          {
            type: "callout",
            variant: "warning",
            title: "«Sin horario» [2]",
            items: [
              "Significa que falta el horario del puesto, así que la persona no acumula días. Complételo en 15.4. Si no tiene puesto, vincúlela antes (4.4).",
            ],
          },
        ],
      },
      {
        id: "9.2",
        numberLabel: "9.2",
        title: "Registrar vacaciones",
        where: "Vacaciones > Registrar vacaciones",
        purpose: "Descontar un período de descanso de entre 1 y 15 días naturales del saldo del trabajador.",
        blocks: [
          {
            type: "paragraph",
            text: "Pulse **Registrar vacaciones** [5] arriba, o desplace la tabla hacia la derecha y pulse **Vacaciones** [2] en la fila de la persona.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/09-03_vacaciones_acciones_33fdba69.jpg",
                alt: "Última columna de la tabla de Vacaciones con botones Ver y Vacaciones",
                caption: "Botones de la última columna: Ver [1] y Vacaciones [2].",
              },
              {
                src: "/assets/aistudio/09-04_registrar_vacaciones_431930c2.jpg",
                alt: "Ventana Registrar vacaciones",
                caption: "Trabajador* [1], disponibles [2], a consumir [3], inicio [4], final [5], observaciones [6] y Guardar vacaciones [7].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija al **Trabajador*** [1].",
              "Mire los días disponibles [2].",
              "Ponga la **Fecha de inicio*** [4] y la **Fecha final*** [5]. El período va de 1 a 15 días naturales.",
              "Compare «A consumir» [3] con «Disponible».",
              "Añada observaciones [6] y pulse **Guardar vacaciones** [7].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El saldo baja y aparece la fecha en «Próximas vacaciones»."],
          },
          {
            type: "callout",
            variant: "error",
            title: "Errores frecuentes",
            items: [
              "El botón está apagado: revise que estén los dos campos de fecha y el trabajador, que el período no pase de 15 días y que haya saldo.",
              "Necesita más de 15 días: registre dos períodos.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Efecto en la prenómina",
            items: ["Los días de vacaciones se descuentan de los días trabajados del mes."],
          },
        ],
      },
      {
        id: "9.3",
        numberLabel: "9.3",
        title: "Ver el historial de una persona",
        where: "Vacaciones > Ver, o ficha del trabajador > pestaña Vacaciones",
        purpose: "Revisar los devengos mensuales, períodos disfrutados y movimientos individuales.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/09-05_ficha_vacaciones_178990fc.jpg",
            alt: "Pestaña Vacaciones en la ficha del trabajador",
            caption: "Saldo actual [1], botón Registrar vacaciones [2], tabla de períodos [3] y movimientos [4].",
          },
          {
            type: "paragraph",
            text: "Pulse **Ver** [1] en su fila, o abra la pestaña **Vacaciones** de su ficha. Verá el saldo [1], los períodos [3] y los movimientos que explican cada suma y resta [4]. Desde ahí también puede registrar vacaciones [2].",
          },
        ],
      },
    ],
  },
  {
    number: 10,
    id: "cap-10",
    title: "Licencias y certificados médicos",
    summary: "Registro obligatorio con adjunto de certificados médicos y generación del modelo SC-4-04.",
    guides: [
      {
        id: "10.1",
        numberLabel: "10.1",
        title: "Registrar un certificado",
        where: "Menú > Licencias y certificados > Registrar certificado",
        purpose: "Documentar una ausencia médica adjuntando su respaldo escaneado para reflejarla en prenómina.",
        blocks: [
          {
            type: "paragraph",
            text: "Tenga el certificado escaneado o fotografiado. El archivo es obligatorio.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/10-01_licencias_02d458d0.jpg",
                alt: "Pantalla Licencias y certificados médicos",
                caption: "Botón Registrar certificado [1], totales [2], filtros [3], archivo adjunto [4] y Generar SC-4-04 [5].",
              },
              {
                src: "/assets/aistudio/10-02_registrar_certificado_e8fdb727.jpg",
                alt: "Ventana Registrar certificado médico",
                caption: "Trabajador* [1], fecha de salida* [2], reincorporación* [3], días [4], archivo* [5] y Guardar certificado [6].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija al **Trabajador*** [1].",
              "Ponga la **Fecha de salida*** [2], el primer día de ausencia.",
              "Ponga la **Fecha de reincorporación*** [3], el día en que vuelve a trabajar.",
              "Compruebe la **Cantidad de días** [4]. Se calcula sola. Ejemplo: salida el 18 y reincorporación el 21 son 3 días.",
              "Adjunte el **Certificado*** [5]. Se admiten PDF, DOC, DOCX, JPG, JPEG y PNG de hasta 10 MB.",
              "Pulse **Guardar certificado** [6].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Aparece en la tabla con sus días. La prenómina del mes mostrará la ausencia."],
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: [
              "Poner como reincorporación el último día de reposo. Es el día siguiente, el primero que trabaja.",
            ],
          },
        ],
      },
      {
        id: "10.2",
        numberLabel: "10.2",
        title: "Consultar y generar el modelo SC-4-04",
        where: "Licencias y certificados, o ficha > Certificados médicos",
        purpose: "Filtrar los certificados por año o persona, abrir el archivo adjunto y generar el modelo oficial.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/10-03_ficha_certificados_60f36368.jpg",
            alt: "Pestaña Certificados médicos en la ficha del trabajador",
            caption: "Selector de año [1], registrar certificado [2], abrir archivo [3] y generar modelo SC-4-04 [4].",
          },
          {
            type: "steps",
            items: [
              "Mire los totales [2] y filtre por año o trabajador [3] en la vista principal.",
              "Abra el certificado adjunto [4].",
              "Pulse **Generar** [5] para crear el SC-4-04. Necesita una plantilla activa de ese tipo (15.9).",
            ],
          },
          {
            type: "paragraph",
            text: "En la ficha de la persona, pestaña **Certificados médicos**, puede elegir el año [1], registrar otro certificado [2], abrir el documento [3] y generar el modelo [4].",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: ["Los certificados no tienen saldo ni se acumulan. Cada uno es un hecho independiente."],
          },
        ],
      },
    ],
  },
  {
    number: 11,
    id: "cap-11",
    title: "Prenómina",
    summary: "Apertura de períodos ordinarios y de días feriados, revisión de cálculos, nocturnidad, CLA, exportación y cierre.",
    introBlocks: [
      {
        type: "paragraph",
        text: "La prenómina calcula lo que corresponde a cada trabajador en el mes. Trabaje en este orden:",
      },
      {
        type: "steps",
        items: [
          "Registre los feriados del mes (15.8).",
          "Registre las vacaciones y los certificados (capítulos 9 y 10).",
          "Abra o cree la prenómina (11.1).",
          "Revise a cada persona (11.2).",
          "Exporte y cierre (11.3).",
        ],
      },
    ],
    guides: [
      {
        id: "11.1",
        numberLabel: "11.1",
        title: "Abrir o crear la prenómina del mes",
        where: "Menú > Prenómina",
        purpose: "Iniciar el borrador ordinario mensual o crear una prenómina de días feriados.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/11-01_prenomina_periodos_e26e38b1.jpg",
            alt: "Selector de período y lista de prenóminas existentes",
            caption: "Selectores de Mes y Año [1], Abrir / Crear prenómina ordinaria [2], Nueva prenómina de feriados [3], Abrir [4] y Calendario anual [5].",
          },
          {
            type: "steps",
            items: [
              "Elija **Mes** y **Año** [1].",
              "Pulse **Abrir / Crear prenómina ordinaria** [2].",
              "Para ver un mes anterior, pulse **Abrir** [4] en su fila.",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El período aparece con el estado «Borrador»."],
          },
          {
            type: "subheading",
            text: "Prenómina de días feriados",
          },
          {
            type: "paragraph",
            text: "**Nueva prenómina de feriados** [3] solo se activa si el mes tiene feriados configurados. Si falta alguno, use el botón **Calendario anual** [5].",
          },
          {
            type: "steps",
            items: [
              "Al pulsar **Nueva prenómina de feriados** [3], escriba el **Nombre de la prenómina**, marque los **Días feriados del mes incluidos** y pulse **Crear prenómina**.",
              "Cada trabajador activo aparece precalculado como «No trabajó · pagar normal (1×)» según las horas del horario de su puesto (sin antigüedad).",
              "Si necesita ajustar un trabajador, pulse **Ajustar** en su fila y elija entre **Sí trabajó el día feriado** (pago doble 2× + antigüedad doble 2×, con **Horas reales** editables), **No trabajó, pero sí se le paga** (pago normal 1×) o **No se le va a pagar** (**Quitar de la prenómina**, lo excluye del Excel), y confirme con **Guardar ajuste**.",
            ],
          },
          {
            type: "callout",
            variant: "warning",
            title: "Sobre borradores y eliminación",
            items: [
              "Puede haber borradores abiertos de varios meses (cada mes admite una prenómina ordinaria y varias de días feriados con nombres distintos).",
              "Si su rol muestra el botón de eliminar debajo de **Abrir**, tenga cuidado: borra el período completo tras confirmar en la ventana **Eliminar período de prenómina** y no se puede deshacer.",
            ],
          },
        ],
      },
      {
        id: "11.2",
        numberLabel: "11.2",
        title: "Revisar los importes",
        where: "Menú > Prenómina > período abierto",
        purpose: "Verificar días, horas, salario de escala, nocturnidad, CLA, antigüedad y categoría académica.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/11-02_prenomina_abierta_258f27c5.jpg",
                alt: "Cabecera de la prenómina abierta con botones de acción",
                caption: "Mes y estado [1], Actualizar trabajadores [2], Cerrar prenómina [3], Exportar Excel [4] y Eliminar período [5].",
              },
              {
                src: "/assets/aistudio/11-03_prenomina_tabla_ad99d9f3.jpg",
                alt: "Tabla de cálculo de trabajadores en Prenómina",
                caption: "Filas por puesto [1], días [2], horas [3], pago [4] y ausencias descontadas [5].",
              },
            ],
          },
          {
            type: "paragraph",
            text: "Compruebe primero el mes y el estado [1]. En la tabla:",
          },
          {
            type: "bullets",
            items: [
              "Quien cambió de puesto en el mes tiene **una fila por cada puesto**, con sus fechas [1]. Es correcto.",
              "Los días [2] se convierten en horas [3], y las horas en pago [4].",
              "«-3 d ausencia» [5] son días descontados por certificado o vacaciones.",
            ],
          },
          {
            type: "paragraph",
            text: "**Cómo se calcula.** Salario del grupo entre 190,6 y por las horas trabajadas. Ejemplo de la captura: 5 500,00 ÷ 190,6 × 72 h = 2 077,65 CUP. La antigüedad y el pago académico se calculan igual, cada uno con su importe mensual.",
          },
          {
            type: "subheading",
            text: "Corregir los datos de una persona",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/11-04_prenomina_editar_85163537.jpg",
            alt: "Desplazamiento horizontal en Prenómina para ver el botón Editar",
            caption: "Barra horizontal inferior [1], botón Editar [2] y Total prenómina [3].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/11-05_detalle_trabajador_1_61d62ce6.jpg",
                alt: "Ventana Detalle de prenómina del trabajador parte 1",
                caption: "Puesto y tarifa [1], antigüedad [2] y pago académico [3].",
              },
              {
                src: "/assets/aistudio/11-06_detalle_trabajador_2_af504124.jpg",
                alt: "Ventana Detalle de prenómina del trabajador parte 2",
                caption: "Días trabajados [4], Usar días propuestos [5], horas/pago [6], Añadir horario nocturno [7], total [8] y Guardar [9].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Desplace la tabla a la derecha con la barra de abajo [1].",
              "Pulse **Editar** [2].",
              "Revise el puesto y la tarifa [1], la antigüedad [2] y el pago académico [3].",
              "Corrija los **Días trabajados** [4] si hace falta. Los decimales van con coma, por ejemplo 20,5. Debajo se indica el máximo permitido.",
              "Para volver al cálculo de la app, pulse **Usar días propuestos** [5].",
              "Si trabajó de noche, pulse **Añadir horario nocturno** [7], indique **Hora inicio**, **Hora fin** y **Noches trabajadas**; la app calcula los tramos 19:00–23:00 y 23:00–07:00 automáticamente. Si el cargo tiene condiciones anormales, marque **Aplicar CLA** y complete los minutos diurnos o nocturnos.",
              "Revise las horas y el pago [6] y el total [8]. Pulse **Guardar** [9].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Cambian el total de la persona y el **Total prenómina** [3]."],
          },
          {
            type: "table",
            title: "Si un importe no es correcto",
            headers: ["Qué falla", "Dónde se corrige"],
            rows: [
              ["Antigüedad", "Fecha de incorporación en la ficha, o los tramos en 15.7"],
              ["Pago de Máster o Doctor", "El título en la ficha, o los importes en 15.7"],
              ["Días de ausencia", "Certificado o vacaciones registradas"],
              ["Salario de escala", "Grupo del cargo o importe del grupo (15.2 y 15.3)"],
              [
                "Falta una persona",
                "Compruebe que tiene puesto (4.4) y pulse **Actualizar trabajadores** [2] (conserva los días editados manualmente)",
              ],
            ],
          },
          {
            type: "paragraph",
            text: "La antigüedad y el pago académico no se editan a mano.",
          },
        ],
      },
      {
        id: "11.3",
        numberLabel: "11.3",
        title: "Exportar y cerrar",
        where: "Menú > Prenómina > período abierto",
        purpose: "Descargar el libro de Excel para nómina, cerrar el período o reabrirlo si necesita corrección.",
        blocks: [
          {
            type: "steps",
            items: [
              "Pulse **Exportar Excel** [4] y revise el archivo.",
              "Cuando todo esté correcto, pulse **Cerrar prenómina** [3]. La app valida que no falten configuraciones de antigüedad ni categoría académica y la cierra al instante con el aviso «Prenómina cerrada».",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El estado cambia a «Cerrada» y aparece la fecha de cierre en la lista de períodos."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Cierre, reapertura y eliminación",
            items: [
              "Mientras esté «Cerrada» no se editan los importes; si detecta un error posterior, un usuario con permiso de gestión puede pulsar **Reabrir** para devolverla a «Borrador».",
              "Si aparece el botón **Eliminar período** [5] (reservado), abre una ventana de confirmación advirtiendo que se borrarán definitivamente el período y todas las capturas asociadas sin posibilidad de deshacerlo. No sirve para salir de la pantalla.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 12,
    id: "cap-12",
    title: "Capacitación",
    summary: "Gestión de carpetas por área, temas, materiales, programación en calendario y registro de asistencia.",
    introBlocks: [
      {
        type: "paragraph",
        text: "El orden es siempre el mismo: **carpeta del área → tema → sesión → participantes**.",
      },
      {
        type: "screenshot",
        src: "/assets/aistudio/12-01_capacitacion_61a80db1.jpg",
        alt: "Pantalla principal de Capacitación",
        caption: "Botones Incorporar carpeta de área [1], Nuevo tema [2], Programar sesión [3], Gestionar en ficha [4] y cifras del año [5].",
      },
      {
        type: "paragraph",
        text: "La pantalla principal muestra a quienes tienen pendiente la capacitación inicial, con el botón **Gestionar en ficha** [4], y las cifras del año [5].",
      },
    ],
    guides: [
      {
        id: "12.1",
        numberLabel: "12.1",
        title: "Crear la carpeta de un área",
        where: "Capacitación > Incorporar carpeta de área",
        purpose: "Habilitar el repositorio de capacitación para un área organizativa.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/12-02_incorporar_carpeta_abe3019b.jpg",
            alt: "Ventana Incorporar carpeta de área en Capacitación",
            caption: "Selector de área [1], objetivo [2] y botón Incorporar carpeta [3].",
          },
          {
            type: "steps",
            items: [
              "Pulse **Incorporar carpeta de área** [1], elija el área [1]. Solo aparecen áreas que ya existen en la entidad.",
              "Escriba el objetivo si quiere [2] y pulse **Incorporar carpeta** [3].",
            ],
          },
        ],
      },
      {
        id: "12.2",
        numberLabel: "12.2",
        title: "Crear un tema y subir materiales",
        where: "Capacitación > Nuevo tema, o dentro de la carpeta > Nuevo tema en esta área",
        purpose: "Registrar los contenidos formativos del área y adjuntar guías en Word o PDF.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/12-03_nuevo_tema_313f39db.jpg",
                alt: "Ventana Nuevo tema en Capacitación",
                caption: "Carpeta [1], nombre [2], frecuencia [3], descripción [4] y Guardar tema [5].",
              },
              {
                src: "/assets/aistudio/12-06_carpetas_y_sesiones_aa006098.jpg",
                alt: "Vista interna de una carpeta de área con temas, documentos y sesiones",
                caption: "Registrar / Participantes [1], Nuevo tema en esta área [2], Subir Word / PDF [3], Programar fecha [4], documentos [5] y Gestionar [6].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija la carpeta [1] y escriba el nombre [2].",
              "Elija la frecuencia [3]: mensual, trimestral, semestral, anual, única vez o según necesidad.",
              "Añada una descripción [4] y pulse **Guardar tema** [5].",
              "En la carpeta, pulse **Subir Word / PDF** [3] para adjuntar materiales. Quedan en el recuadro de documentos [5].",
            ],
          },
        ],
      },
      {
        id: "12.3",
        numberLabel: "12.3",
        title: "Programar una sesión",
        where: "Capacitación > Programar sesión, o Programar fecha en el tema",
        purpose: "Agendar una fecha de impartición dentro del calendario de capacitación.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/12-04_programar_sesion_e9be10d1.jpg",
                alt: "Ventana Programar sesión de capacitación",
                caption: "Carpeta [1], tema [2], fecha [3], observaciones [4] y Programar en calendario [5].",
              },
              {
                src: "/assets/aistudio/12-05_calendario_9329a7b9.jpg",
                alt: "Calendario de sesiones de capacitación",
                caption: "Filtros del calendario [1] y sesiones programadas del mes [2].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija la carpeta [1] y el tema [2].",
              "Ponga la fecha [3] y, si las hay, observaciones como el local o el instructor [4].",
              "Pulse **Programar en calendario** [5].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La sesión aparece en su mes [2]. Si no la ve, revise los filtros [1]."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: ["La frecuencia es de referencia. Programe cada sesión del año."],
          },
        ],
      },
      {
        id: "12.4",
        numberLabel: "12.4",
        title: "Registrar la asistencia",
        where: "Pulse la sesión en el calendario, Registrar / Participantes o Gestionar",
        purpose: "Anotar qué trabajadores recibieron la capacitación y actualizar sus fichas de golpe.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/12-07_registrar_sesion_1_1bda46df.jpg",
                alt: "Ventana Registrar sesión parte 1: fecha, estado y observaciones",
                caption: "Fecha [1], estado [2], observaciones [3] y Eliminar sesión [4].",
              },
              {
                src: "/assets/aistudio/12-08_registrar_sesion_2_ef683402.jpg",
                alt: "Ventana Registrar sesión parte 2: selección de participantes",
                caption: "Marcar visibles [5], buscador [6], filtro de área [7], lista [8] y Guardar sesión [9].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Confirme la fecha [1].",
              "Elija el estado [2]: **Realizada**, o **No realizada** con el motivo en observaciones [3].",
              "Busque a los participantes [6] o cambie el filtro de área [7].",
              "Márquelos en la lista [8]. **Marcar visibles** [5] selecciona a todos los que ve.",
              "Pulse **Guardar sesión** [9].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Cada participante tiene un registro «Recibida» en su ficha, en **Información adicional**."],
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: [
              "«No hay trabajadores que coincidan»: el filtro está puesto en un área sin personas vinculadas. Cambie el área.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Eliminar sesión [4]",
            items: [
              "La quita del calendario. Si no se hizo, márquela como **No realizada** para conservar la constancia.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 13,
    id: "cap-13",
    title: "Seguridad y Salud en el Trabajo (SST)",
    summary: "Capacitaciones por cargo, matriz de riesgos, medidas preventivas, EPP, inspecciones, accidentes, aptitud, emergencias y comité.",
    introBlocks: [
      {
        type: "screenshot",
        src: "/assets/aistudio/13-01_sst_general_9c358ae2.jpg",
        alt: "Cabecera general del módulo Seguridad y Salud en el Trabajo",
        caption: "Avisos pendientes [1], cifras de SST [2] y cuatro pestañas de trabajo [3].",
      },
      {
        type: "paragraph",
        text: "Arriba están los trabajadores con avisos pendientes [1] y las cifras [2]. El trabajo se reparte en cuatro pestañas [3]:",
      },
      {
        type: "table",
        headers: ["Pestaña", "Qué se hace"],
        rows: [
          ["1. **Capacitaciones por Cargo y Calendario**", "13.1"],
          ["2. **Riesgos, Matriz y Plan de Prevención**", "13.2 y 13.3"],
          ["3. **EPP e Inspecciones de Seguridad**", "13.4 y 13.5"],
          ["4. **Accidentes, Salud Ocup., Emergencias y Comité**", "13.6 y 13.7"],
        ],
      },
    ],
    guides: [
      {
        id: "13.1",
        numberLabel: "13.1",
        title: "Capacitaciones de seguridad",
        where: "SST > pestaña 1",
        purpose: "Crear carpetas por cargo, temas y sesiones de seguridad en el trabajo.",
        blocks: [
          {
            type: "paragraph",
            text: "En **SST** las carpetas son **por cargo**. En **Capacitación** son por área.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-03_sst_carpetas_por_cargo_7f22b7b7.jpg",
                alt: "Carpetas de capacitación SST por cargo",
                caption: "+ Añadir cargo [1], selector de carpeta [2], + Nuevo tema de SST [3], Programar sesión [4] y Adjuntar PDF / Word [5].",
              },
              {
                src: "/assets/aistudio/13-02_sst_calendario_b9c9072f.jpg",
                alt: "Calendario de capacitaciones SST",
                caption: "+ Programar fecha de sesión [1], filtros [2] y sesiones en calendario [3].",
              },
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-04_sst_crear_carpeta_a707f89b.jpg",
                alt: "Ventana crear carpeta SST del cargo",
                caption: "Selector de cargo [1] y botón Crear carpeta del cargo [2].",
              },
              {
                src: "/assets/aistudio/13-05_sst_nuevo_tema_6bddb868.jpg",
                alt: "Ventana Nuevo tema de SST",
                caption: "Nombre [1], descripción [2], frecuencia [3] y Crear tema [4].",
              },
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/13-06_sst_programar_sesion_bc557c37.jpg",
            alt: "Ventana Programar sesión de SST",
            caption: "Tema [1], fecha [2], observaciones [3] y botón Guardar en calendario [4].",
          },
          {
            type: "steps",
            items: [
              "**Cree la carpeta.** Pulse **+ Añadir cargo** [1], elija el cargo [1] y pulse **Crear carpeta del cargo** [2]. Cada cargo tiene una sola carpeta.",
              "**Cree el tema.** Seleccione la carpeta [2] y pulse **+ Nuevo tema de SST** [3]. Escriba el nombre [1], la descripción [2] y la frecuencia [3]. Pulse **Crear tema** [4].",
              "**Adjunte materiales** con **Adjuntar PDF / Word** [5].",
              "**Programe la sesión** con **Programar sesión** [4] o **+ Programar fecha de sesión** [1]. Elija el tema [1], la fecha [2] y las observaciones [3]. Pulse **Guardar en calendario** [4].",
              "**Registre la asistencia.** Pulse la sesión en el calendario [3] para abrir **Gestión de sesión de SST y participantes**. Elija el **Estado de la sesión** (`Programada`, `Realizada`, `No realizada`, `Cancelada` o `Reprogramada`); al elegir `Realizada`, seleccione a los trabajadores (puede pulsar **Seleccionar todos los del cargo** para marcar automáticamente los del **Cargo objetivo**) y pulse **Guardar cambios** (o **Eliminar sesión** si desea quitarla).",
            ],
          },
          {
            type: "paragraph",
            text: "Use los filtros [2] del calendario para ver un año, cargo, tema o estado concretos.",
          },
        ],
      },
      {
        id: "13.2",
        numberLabel: "13.2",
        title: "Evaluar un riesgo",
        where: "SST > pestaña 2 > + Evaluar nuevo riesgo",
        purpose: "Identificar peligros por cargo y área y ubicarlos en la matriz de severidad y probabilidad.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-07_matriz_de_riesgos_0cd3952e.jpg",
                alt: "Matriz de riesgos en SST pestaña 2",
                caption: "Botón + Evaluar nuevo riesgo [1] y casillas interactivas de la matriz [2].",
              },
              {
                src: "/assets/aistudio/13-08_evaluar_riesgo_40754703.jpg",
                alt: "Formulario Evaluar nuevo riesgo",
                caption: "Cargo [1], área [2], tipo [3], local [4], Peligro* [5], probabilidad [6], severidad [7], controles [8] y Registrar en Matriz [9].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Indique el cargo expuesto [1] y el área [2]. Déjelo en «General» si afecta a todos.",
              "Elija el tipo de riesgo [3] y el local [4].",
              "Describa el **Peligro*** [5]. Sea concreto: «Cable pelado en el tablero del taller» ayuda más que «Riesgo eléctrico».",
              "Elija la probabilidad [6] y la severidad [7].",
              "Anote las consecuencias y los controles que ya existen [8].",
              "Pulse **Registrar en Matriz** [9].",
            ],
          },
          {
            type: "table",
            title: "Nivel calculado por la app",
            headers: ["Probabilidad", "Leve", "Moderada", "Grave", "Extrema"],
            rows: [
              ["Alta", "Moderado", "Importante", "Crítico", "Crítico"],
              ["Media", "Bajo", "Moderado", "Importante", "Crítico"],
              ["Baja", "Bajo", "Bajo", "Moderado", "Importante"],
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El riesgo suma en su casilla de la matriz [2]. Pulse la casilla para filtrar la lista por ese nivel."],
          },
        ],
      },
      {
        id: "13.3",
        numberLabel: "13.3",
        title: "Crear y seguir una medida",
        where: "SST > pestaña 2",
        purpose: "Asignar medidas preventivas o correctivas con responsable y fecha límite y darles seguimiento.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-09_riesgos_y_medidas_c8fc4567.jpg",
                alt: "Listado de riesgos y medidas preventivas en SST",
                caption: "Valoración del riesgo [1], + Medida [2], Marcar controlado [3], + Nueva medida preventiva / correctiva [4] y Actualizar estado [5].",
              },
              {
                src: "/assets/aistudio/13-10_nueva_medida_452cee2d.jpg",
                alt: "Ventana Nueva medida preventiva o correctiva",
                caption: "Acción [1], origen [2], prioridad [3], responsable [4], Fecha límite* [5] y Guardar medida [6].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "En la fila del riesgo, junto a su valoración [1], pulse **+ Medida** [2]. Si la medida no viene de un riesgo, use **+ Nueva medida preventiva / correctiva** [4].",
              "Describa la acción [1]. Elija su origen [2] y la prioridad [3].",
              "Asigne un responsable [4] y una **Fecha límite*** [5].",
              "Pulse **Guardar medida** [6].",
              "Conforme avance, pulse **Actualizar estado** [5]: seleccione entre **Pendiente**, **En ejecución**, **Completada**, **Vencida** o **Cancelada (requiere justificación)** (en este último caso debe completar **Justificación de la cancelación***), añada **Notas de verificación / eficacia** si aplica y pulse **Guardar estado**.",
              "Cuando el riesgo esté resuelto, pulse **Marcar controlado** [3] (se aplica de inmediato).",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "La app marca como «Vencida» la medida que pasa de fecha. Póngale siempre un responsable, porque sin él nadie sabe a quién le toca.",
            ],
          },
        ],
      },
      {
        id: "13.4",
        numberLabel: "13.4",
        title: "Controlar los EPP",
        where: "SST > pestaña 3",
        purpose: "Mantener el catálogo de equipos de protección personal, asignarlos a cada cargo y registrar entregas.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/13-11_epp_e_inspecciones_4a4c67c0.jpg",
            alt: "Pestaña 3 de SST: EPP e Inspecciones de seguridad",
            caption: "+ Catálogo EPP [1], + Asignar EPP a Cargo [2], + Registrar entrega a trabajador [3], historial [4], + Registrar inspección [5] y + Añadir hallazgo / verificación [6].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-12_catalogo_epp_24363869.jpg",
                alt: "Ventana Catálogo EPP",
                caption: "Nombre [1], vida útil en días [2], existencias [3], stock mínimo [4] y Guardar en catálogo [5].",
              },
              {
                src: "/assets/aistudio/13-13_asignar_epp_a_cargo_8977b102.jpg",
                alt: "Ventana Asignar EPP a Cargo",
                caption: "Cargo [1], equipo [2], frecuencia en meses [3] y Vincular al cargo [4].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "**Cree el equipo.** Pulse **+ Catálogo EPP** [1]. Escriba el nombre [1], la vida útil en días [2], las existencias [3] y la cantidad mínima para avisar [4]. Pulse **Guardar en catálogo** [5].",
              "**Diga qué cargo lo necesita.** Pulse **+ Asignar EPP a Cargo** [2]. Elija el cargo [1], el equipo [2] y cada cuántos meses se repone [3]. Pulse **Vincular al cargo** [4].",
              "**Registre la entrega.** Pulse **+ Registrar entrega a trabajador** [3]. También puede hacerlo desde la ficha (5.5).",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La entrega aparece en el historial [4] con la fecha de reposición."],
          },
        ],
      },
      {
        id: "13.5",
        numberLabel: "13.5",
        title: "Hacer una inspección",
        where: "SST > pestaña 3 > + Registrar inspección",
        purpose: "Documentar inspecciones de seguridad y generar medidas correctivas automáticas ante hallazgos.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/13-14_registrar_inspeccion_d5e314fb.jpg",
                alt: "Ventana Registrar inspección de seguridad",
                caption: "Área [1], tipo [2], Inspector / Responsable* [3], fecha [4], estado [5] y Guardar inspección [6].",
              },
              {
                src: "/assets/aistudio/13-15_hallazgo_598c7cb3.jpg",
                alt: "Ventana Añadir hallazgo o verificación de inspección",
                caption: "Punto verificado [1], Cumple [2], problema [3], severidad [4], fecha límite [5], medida automática [6] y Guardar verificación [7].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija el área [1] y el tipo [2].",
              "Escriba el **Inspector / Responsable*** [3], la fecha [4] y el estado [5]. Pulse **Guardar inspección** [6].",
              "En la inspección, pulse **+ Añadir hallazgo / verificación** [6] por cada punto revisado.",
              "Escriba qué verificó [1]. Marque **Cumple** [2] si está bien.",
              "Si no cumple, describa el problema [3] y ponga la severidad [4] y la fecha límite [5].",
              "Deje marcada **Crear automáticamente medida correctiva** [6] para que pase al plan de prevención.",
              "Pulse **Guardar verificación** [7].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Si hubo un incumplimiento, la medida está en la pestaña 2."],
          },
        ],
      },
      {
        id: "13.6",
        numberLabel: "13.6",
        title: "Registrar un accidente o la aptitud",
        where: "SST > pestaña 4",
        purpose: "Anotar incidentes o accidentes laborales y actualizar los chequeos médicos ocupacionales.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/13-16_accidentes_y_aptitud_884c5722.jpg",
            alt: "Pestaña 4 de SST: Accidentes e incidentes y Salud Ocupacional",
            caption: "Formulario de suceso [1], + Registrar suceso [2], lista [3], Salud Ocupacional [4] y resultados de aptitud [5].",
          },
          {
            type: "subheading",
            text: "Accidente o incidente",
          },
          {
            type: "steps",
            items: [
              "Rellene los datos del suceso [1]: tipo, fecha, trabajador, severidad, descripción, causas inmediatas y días perdidos.",
              "Elija bien el tipo. **Incidente** es sin lesión. **Accidente** es con lesión.",
              "Pulse **+ Registrar suceso** [2]. Quedará en la lista [3].",
            ],
          },
          {
            type: "subheading",
            text: "Aptitud",
          },
          {
            type: "steps",
            items: [
              "En **Salud Ocupacional** [4], elija al trabajador, el tipo de chequeo y el estado: apto, apto con restricciones, no apto temporal o pendiente.",
              "Ponga las fechas de evaluación y del próximo chequeo, y pulse **Guardar aptitud**.",
              "El resultado aparece debajo [5]. No escriba diagnósticos.",
            ],
          },
        ],
      },
      {
        id: "13.7",
        numberLabel: "13.7",
        title: "Emergencias, comité y procedimientos",
        where: "SST > pestaña 4 (parte inferior)",
        purpose: "Registrar simulacros, actas del comité, PTS y consultar el cumplimiento por cargo.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/13-17_emergencias_comite_pts_2ad5da7b.jpg",
            alt: "Apartados inferiores de la pestaña 4 de SST",
            caption: "Emergencias [1], Comité de Seguridad y Salud [2], Procedimientos de Trabajo Seguro [3] y Cumplimiento por Cargo [4].",
          },
          {
            type: "table",
            headers: ["N.º", "Apartado", "Qué registrar"],
            rows: [
              ["[1]", "**Emergencias y Contra Incendios**", "Planes y simulacros, con su fecha. Botón **Añadir**"],
              ["[2]", "**Comité de Seguridad y Salud**", "Actas, acuerdos e integrantes. Botón **Registrar**"],
              ["[3]", "**Procedimientos de Trabajo Seguro**", "Código, título y si exige permiso especial. Botón **Guardar PTS**"],
              ["[4]", "**Resumen de Cumplimiento por Cargo**", "Solo consulta. Un cargo con 0 temas aún no tiene capacitación de SST"],
            ],
          },
        ],
      },
    ],
  },
  {
    number: 14,
    id: "cap-14",
    title: "Documentos pendientes",
    summary: "Generación individual de contratos, anexos, resoluciones, movimientos de nómina y modelos SC-4-04, y lotes ZIP masivos.",
    guides: [
      {
        id: "14.1",
        numberLabel: "14.1",
        title: "Generar un documento",
        where: "Menú > Documentos pendientes",
        purpose: "Crear contratos, anexos, resoluciones, movimientos de nómina y modelos SC-4-04 a partir de las plantillas activas.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/14-01_documentos_pendientes_c5489287.jpg",
            alt: "Listado de Documentos pendientes por generar",
            caption: "Lista de documentos pendientes [1], etiqueta de estado [2] y botón Generar documento [3].",
          },
          {
            type: "steps",
            items: [
              "Espere a que cargue la lista [1]. Puede tardar unos segundos.",
              "Localice a la persona. Bajo su nombre se indica qué documento es, y la etiqueta [2] muestra su estado.",
              "Pulse **Generar documento** [3].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "El documento desaparece de la lista y está en la ficha de la persona, pestaña **Documentos**, con la etiqueta «Generado».",
            ],
          },
          {
            type: "callout",
            variant: "error",
            title: "Si dice «Falta plantilla»",
            items: [
              "No hay una plantilla activa de ese tipo. Actívela (15.9) y vuelva a intentarlo.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Lotes masivos (ZIP)",
            items: [
              "Cuando un cambio masivo afecta a **más de 5 trabajadores** (por ejemplo, un aumento general de escala salarial), los documentos se agrupan automáticamente en la sección **Lotes masivos (ZIP)** para crear y descargar todos en un archivo comprimido (**Crear ZIP**, **Descargar ZIP**, **Detalle** o **Reintentar**).",
            ],
          },
        ],
      },
    ],
  },
]
