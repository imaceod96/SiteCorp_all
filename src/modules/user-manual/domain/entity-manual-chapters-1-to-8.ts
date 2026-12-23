import type { EntityChapter } from "./entity-manual-types"

export const ENTITY_CHAPTERS_1_TO_8: EntityChapter[] = [
  {
    number: 1,
    id: "cap-1",
    title: "Primeros pasos",
    summary: "Cómo moverse por el menú lateral y reglas generales que aplican en toda la aplicación.",
    guides: [
      {
        id: "1.1",
        numberLabel: "1.1",
        title: "El menú",
        purpose: "Conocer todas las secciones disponibles en su entidad y cómo abrir las opciones de Personas.",
        blocks: [
          {
            type: "paragraph",
            text: "Arriba a la izquierda aparece el nombre de la entidad en la que está trabajando. Mírelo antes de guardar nada si tiene acceso a más de una. Si su entidad tiene otras por debajo, en **Resumen** puede elegir si ve solo la suya o también las demás.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/01-01_menu_lateral_e41a830a.jpg",
                alt: "Menú lateral principal de la entidad",
                caption: "Menú lateral con las 11 secciones principales de la entidad.",
              },
              {
                src: "/assets/aistudio/01-02_menu_personas_abierto_ad95544e.jpg",
                alt: "Submenú Personas desplegado en el menú lateral",
                caption: "Al pulsar Personas [1] se despliegan Candidatos [2], Trabajadores [3] y Reingresos [4].",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Opción", "Para qué se usa"],
            rows: [
              ["[1]", "**Resumen**", "Avisos pendientes, cifras de la plantilla y reportes"],
              ["[2]", "**Personas**", "Candidatos, trabajadores y personas dadas de baja"],
              ["[3]", "**Contratación**", "Cubrir los puestos vacantes"],
              ["[4]", "**Plantilla**", "Ver las plazas, quién las ocupa y cuáles están libres"],
              ["[5]", "**Capacitación**", "Temas, sesiones y participantes por área"],
              ["[6]", "**SST**", "Seguridad y salud en el trabajo"],
              ["[7]", "**Vacaciones**", "Saldos y períodos de vacaciones"],
              ["[8]", "**Licencias y certificados**", "Certificados médicos"],
              ["[9]", "**Prenómina**", "Preparación mensual del pago"],
              ["[10]", "**Documentos pendientes**", "Contratos y otros documentos sin generar"],
              ["[11]", "**Ajustes**", "Configuración de la entidad, usuarios y este manual"],
            ],
          },
          {
            type: "paragraph",
            text: "**Personas** [1] se despliega al pulsarla y muestra **Candidatos** [2], **Trabajadores** [3] y **Reingresos** [4].",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Si le falta alguna opción",
            items: [
              "Su entidad no tiene habilitado ese módulo o su rol no le da permiso. Consulte al administrador de su entidad.",
            ],
          },
        ],
      },
      {
        id: "1.2",
        numberLabel: "1.2",
        title: "Reglas que valen en toda la app",
        purpose: "Evitar confusiones al filtrar listas, recorrer tablas anchas o confirmar formularios.",
        blocks: [
          {
            type: "bullets",
            items: [
              "**Añadir filtro** reduce la lista. El contador de al lado indica cuántos resultados ve, por ejemplo «4 de 4». Si falta alguien, quite los filtros antes de darlo por perdido.",
              "Las tablas anchas se desplazan hacia la derecha. En **Vacaciones** y **Prenómina** los botones de acción están en la última columna.",
              "**Cancelar** o la **X** cierran la ventana sin guardar.",
              "Si el botón de confirmar está apagado, falta algún dato obligatorio. Busque el recuadro rojo **Datos pendientes**.",
              "**Actualizar** vuelve a cargar los datos de la pantalla.",
              "Algunas pantallas tardan unos segundos. Espere a que termine de cargar antes de pensar que está vacía.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 2,
    id: "cap-2",
    title: "Resumen",
    summary: "Avisos pendientes del día, indicadores de la plantilla y reportes gráficos del personal.",
    guides: [
      {
        id: "2.1",
        numberLabel: "2.1",
        title: "Revisar los avisos del día",
        where: "Menú > Resumen > Vista general",
        purpose: "Ver de un vistazo lo que falta por completar.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/02-01_resumen_avisos_a64045e3.jpg",
            alt: "Pestaña Vista general de Resumen con avisos pendientes",
            caption: "Pestañas Vista general [1] y Reportes [2] con accesos directos a los avisos pendientes [3]–[5].",
          },
          {
            type: "steps",
            items: [
              "Abra **Resumen**. Se muestra la pestaña **Vista general** [1].",
              "Atienda los avisos de arriba abajo según la tabla siguiente.",
            ],
          },
          {
            type: "table",
            headers: ["Aviso", "Qué significa", "Qué pulsar"],
            rows: [
              [
                "Información pendiente en el Registro de Altas y Bajas",
                "Falta la procedencia o el motivo de baja de alguien",
                "**Revisar datos** [3] y siga 7.3",
              ],
              [
                "Capacitación inicial pendiente",
                "Una persona nueva, o que cambió de cargo, no tiene registrada su capacitación",
                "**Gestionar en ficha** [4] y siga 5.4",
              ],
              [
                "Avisos de SST pendientes",
                "Falta la instrucción de seguridad, la entrega de EPP o la evaluación",
                "**Ir a SST de la entidad** [5], o la ficha de la persona",
              ],
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Al completar los datos pendientes, la persona deja de aparecer en el aviso."],
          },
        ],
      },
      {
        id: "2.2",
        numberLabel: "2.2",
        title: "Leer las cifras",
        where: "Menú > Resumen > Vista general",
        purpose: "Interpretar los indicadores de plantilla, candidatos, contratos vigentes e información general.",
        blocks: [
          {
            type: "paragraph",
            text: "Bajo los avisos están las cifras de la plantilla [1]:",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/02-02_resumen_indicadores_6a8471b7.jpg",
            alt: "Indicadores de plantilla, candidatos y contratos vigentes en Resumen",
            caption: "Bloque de indicadores de plantilla [1], resumen de candidatos [2] y acceso a vencimientos [3].",
          },
          {
            type: "table",
            headers: ["Cifra", "Qué cuenta"],
            rows: [
              ["Plantilla autorizada", "Todas las plazas de los puestos activos"],
              ["Trabajadores activos", "Personas con estado laboral activo, tengan puesto o no"],
              ["Puestos ocupados", "Plazas que ya tienen a alguien"],
              ["Vacantes", "Autorizadas menos ocupadas"],
              ["Ocupación", "Ocupadas entre autorizadas"],
            ],
          },
          {
            type: "paragraph",
            text: "Ejemplo de la captura: 6 plazas, 1 ocupada y 5 vacantes dan un 16,7 % de ocupación.",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Es normal que «Trabajadores activos» sea mayor que «Puestos ocupados»",
            items: [
              "Significa que hay personas sin vincular a un puesto. Se resuelve en 4.4.",
            ],
          },
          {
            type: "paragraph",
            text: "Más abajo verá el resumen de candidatos [2] y los contratos vigentes. **Próximos a vencer > Ver vencimientos** [3] abre la lista descrita en 6.6. Al final está la **Información general** de la entidad [1].",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/02-03_resumen_informacion_general_6b4b8b0e.jpg",
            alt: "Sección Información general al final de Resumen",
            caption: "Datos identificativos y ubicación en la tarjeta de Información general [1].",
          },
        ],
      },
      {
        id: "2.3",
        numberLabel: "2.3",
        title: "Ver los reportes",
        where: "Menú > Resumen > Reportes",
        purpose: "Consultar la distribución de los trabajadores activos.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/02-04_reportes_3c8e53a0.jpg",
            alt: "Pestaña Reportes en Resumen",
            caption: "Pestaña Reportes [1] con gráficos por edad [2], sexo [3], color de piel y nivel académico.",
          },
          {
            type: "paragraph",
            text: "Pulse la pestaña **Reportes** [1]. Muestra cómo se reparten los trabajadores activos por edad [2], sexo [3], color de piel y nivel académico.",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Si un reporte dice «Sin información»",
            items: [
              "Ese dato falta en la ficha de alguna persona. Complételo como se explica en 5.2.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 3,
    id: "cap-3",
    title: "Candidatos",
    summary: "Registro de aspirantes, captación mediante enlace o código QR y edición de fichas.",
    introBlocks: [
      {
        type: "paragraph",
        text: "Un candidato es una persona que todavía no trabaja en la entidad. Al contratarla, sus datos pasan a su ficha de trabajador.",
      },
    ],
    guides: [
      {
        id: "3.1",
        numberLabel: "3.1",
        title: "Registrar un candidato",
        where: "Personas > Candidatos",
        purpose: "Añadir manualmente a una persona interesada en trabajar en la entidad.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/03-01_candidatos_0ad893dc.jpg",
            alt: "Listado de candidatos con buscador y botones principales",
            caption: "Vista de Candidatos: + Nuevo candidato [1], Enlace y QR [2], buscador [3], filtros [4] y tabla [5].",
          },
          {
            type: "steps",
            items: [
              "Busque a la persona por nombre o identificación [3] para no registrarla dos veces.",
              "Pulse **+ Nuevo candidato** [1].",
              "Rellene el formulario siguiendo las tres partes que se muestran a continuación.",
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/03-02_nuevo_candidato_1_9a46baf3.jpg",
            alt: "Formulario Nuevo candidato parte 1: datos personales",
            caption: "Primera parte del formulario: datos de identidad y estado civil [1]–[8].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Nombre*** y **Primer apellido***", "Como figuran en el carné"],
              ["[2]", "**Segundo apellido**", ""],
              ["[3]", "**Identificación***", "Los 11 dígitos, sin espacios"],
              ["[4]", "**Fecha de nacimiento***", "Formato dd/mm/aaaa"],
              ["[5]", "**Sexo**", ""],
              ["[6]", "**Color de piel**", "Se usa en los reportes"],
              ["[7]", "**Estado civil** y **Afiliación política**", ""],
              ["[8]", "**Retirado** o **Recontratado**", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/03-03_nuevo_candidato_2_eb031b28.jpg",
            alt: "Formulario Nuevo candidato parte 2: contacto y dirección",
            caption: "Segunda parte del formulario: contacto, provincia, municipio y nivel educacional [9]–[15].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[9]", "**Teléfono** y **Email**", ""],
              ["[10]", "**Dirección particular***", "Calle, número y entrecalles"],
              ["[11]", "**Provincia***", "Elíjala antes que el municipio"],
              ["[12]", "**Municipio***", "Se activa al elegir la provincia"],
              ["[13]", "**Área de interés**", ""],
              ["[14]", "**Nivel educacional**", ""],
              ["[15]", "**Máster / Doctor**", "Márquelo si tiene el título. Influye en el pago"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/03-04_nuevo_candidato_3_c1341685.jpg",
            alt: "Formulario Nuevo candidato parte 3: profesión y cierre",
            caption: "Tercera parte del formulario: profesión, licencias, chequeos y botón Guardar candidato [16]–[20].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[16]", "**Profesión u oficio***", "Lo que la persona es, aunque el puesto pida otra cosa"],
              ["[17]", "**Licencias de conducción**", "Puede elegir varias. Déjelo vacío si no conduce"],
              ["[18]", "**Chequeo Preempleo** y **Antecedentes Penales**", "Márquelos cuando estén comprobados"],
              ["[19]", "**Tiene medidas disciplinarias**", "Solo si procede"],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Guardar candidato** [20]."],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La persona aparece en la lista de Candidatos [5]."],
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: ["El municipio está apagado: falta elegir primero la provincia."],
          },
        ],
      },
      {
        id: "3.2",
        numberLabel: "3.2",
        title: "Recibir candidatos por enlace o QR",
        where: "Personas > Candidatos > Enlace y QR",
        purpose: "Permitir que cada persona rellene sus propios datos desde su teléfono.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/03-05_enlace_y_qr_1119d12a.jpg",
            alt: "Ventana Enlace y QR para postulación de candidatos",
            caption: "Opciones de Enlace activo [1], descarga del código QR [2], copia del enlace [3], vista previa [4] y regeneración [5].",
          },
          {
            type: "steps",
            items: [
              "En la lista de Candidatos pulse **Enlace y QR** [2] (en la barra superior) y compruebe que **Enlace activo** [1] está encendido.",
              "Elija cómo compartirlo: pulse **Descargar PNG** o **Descargar SVG** [2] para imprimir el QR, o pulse **Copiar enlace** [3] para enviarlo por mensaje o correo.",
              "Pulse **Abrir** [4] si quiere ver el formulario tal como lo verá el candidato.",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Las personas que envían el formulario aparecen en la lista de Candidatos."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "El enlace es siempre el mismo y sirve para muchas personas.",
              "Para dejar de recibir solicitudes, apague **Enlace activo**.",
              "**Regenerar enlace** [5] anula el QR y el enlace anteriores. Los carteles ya impresos dejarán de funcionar.",
              "Los registros entran en su entidad y en la Bolsa Global de SiteCorp, según avisa la propia ventana.",
            ],
          },
        ],
      },
      {
        id: "3.3",
        numberLabel: "3.3",
        title: "Consultar o corregir un candidato",
        where: "Personas > Candidatos > ficha de la persona",
        purpose: "Revisar su historial, añadir documentación, editar datos o iniciar su contratación.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/03-06_ficha_candidato_c460a9c6.jpg",
            alt: "Ficha individual de un candidato",
            caption: "Botones Contratar [1] y Editar candidato [2], junto con las pestañas de información [3].",
          },
          {
            type: "steps",
            items: [
              "En la lista, abra a la persona.",
              "Use las pestañas [3] para ver sus datos, experiencia, formación, documentos y notas.",
              "Pulse **Editar candidato** [2] para corregir algo.",
              "Pulse **Contratar** [1] cuando vaya a incorporarla. Siga en 4.1.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 4,
    id: "cap-4",
    title: "Incorporar trabajadores",
    summary: "Los cuatro caminos posibles para sumar personal según si es candidato, nuevo ingreso, histórico o reingreso.",
    introBlocks: [
      {
        type: "table",
        title: "Elija el camino correcto",
        headers: ["Situación", "Qué usar", "Crea contrato"],
        rows: [
          ["Está en Candidatos", "Cubrir puesto (4.1)", "Sí"],
          ["Es nueva y no está en Candidatos", "Nuevo trabajador (4.2)", "Sí"],
          ["Ya trabajaba aquí antes de usar SiteCorp", "Migrar trabajador (4.3) y Vincular a plantilla (4.4)", "No"],
          ["Trabajó aquí y fue dada de baja", "Reingresos (7.2)", "Sí (según categoría del cargo)"],
        ],
      },
      {
        type: "callout",
        variant: "tip",
        title: "Antes de contratar",
        items: [
          "Necesita un puesto con vacantes, sus funciones y un representante vigente en la fecha de firma. Se configuran en **Ajustes** (capítulo 15).",
        ],
      },
    ],
    guides: [
      {
        id: "4.1",
        numberLabel: "4.1",
        title: "Contratar a un candidato",
        where: "Menú > Contratación",
        purpose: "Asignar un puesto vacante a un candidato registrado en su entidad y generar su contrato.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/04-01_contratacion_556771bf.jpg",
            alt: "Pantalla principal de Contratación con puestos vacantes",
            caption: "Totales de vacantes [1], buscador [2], botón Cubrir puesto [3] y Ver ocupantes [4].",
          },
          {
            type: "paragraph",
            text: "La parte superior indica cuántos puestos tienen vacantes [1]. Puede buscar por puesto, cargo o área [2] y ver quién ocupa ya cada puesto en **Ver ocupantes** [4].",
          },
          {
            type: "subheading",
            text: "1. Elija el puesto y la persona",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-02_cubrir_puesto_1_5086c3a9.jpg",
            alt: "Asistente Cubrir puesto parte 1: candidato, puesto y funciones",
            caption: "Selección del candidato [1], resumen del puesto [2], funciones [3] y aviso de Movimiento de nómina [4].",
          },
          {
            type: "steps",
            items: [
              "Pulse **Cubrir puesto** [3] en el puesto que corresponda.",
              "Busque y seleccione a la persona [1].",
              "Revise el puesto, el salario y las vacantes [2]. Si no es el puesto correcto, cancele.",
              "Elija las funciones [3]. **Ver contenido** muestra el texto completo.",
              "Lea el recuadro **Movimiento de nómina** [4]. Indica si ese documento se generará para el cargo.",
            ],
          },
          {
            type: "subheading",
            text: "2. Rellene los datos del contrato",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-03_cubrir_puesto_2_d7c34dd8.jpg",
            alt: "Asistente Cubrir puesto parte 2: fechas y condiciones de pago",
            caption: "Campos de incorporación, contrato, firma y forma de pago [5]–[12].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[5]", "**Fecha de incorporación***", "Primer día en el puesto"],
              ["[6]", "**Tipo de contrato***", "Determinado (con fecha final) o indeterminado"],
              ["[7]", "**Inicio del contrato***", ""],
              ["[8]", "**Final del contrato**", "Solo se activa si es determinado"],
              ["[9]", "**Fecha de firma***", "Puede ser anterior al inicio"],
              ["[10]", "**Lugar de firma***", "Aparece el municipio de la entidad. Cámbielo si hace falta"],
              ["[11]", "**Forma de pago***", ""],
              ["[12]", "**Día / momento de pago**", "Ejemplo: Día 10 de cada mes"],
            ],
          },
          {
            type: "subheading",
            text: "3. Revise quién firma y cuánto se paga",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/04-04_cubrir_puesto_3_50668c3c.jpg",
                alt: "Asistente Cubrir puesto parte 3: datos pendientes y representante",
                caption: "Datos pendientes [13], representante que firma [14], salario de escala [15] y pagos adicionales [16].",
              },
              {
                src: "/assets/aistudio/04-05_cubrir_puesto_4_286bf9d5.jpg",
                alt: "Asistente Cubrir puesto parte 4: otros conceptos y total contractual",
                caption: "Condiciones laborales anormales [17], otros pagos [18], Total contractual [19] y resumen [20].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "El recuadro rojo [13] enumera lo que falta. Desaparece al completarlo.",
              "El representante [14] se muestra al poner la fecha de firma.",
              "El salario de escala [15] viene del cargo y no se edita aquí.",
              "Si hay otros pagos, pulse **Añadir concepto** en **Pagos adicionales** [16], **Condiciones laborales anormales** [17] u **Otros pagos** [18] y escriba la **Descripción** del concepto adicional (no se ingresan importes monetarios en esas filas).",
              "Compruebe el **Total contractual** [19] y el resumen [20].",
            ],
          },
          {
            type: "subheading",
            text: "4. Confirme",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-06_cubrir_puesto_5_b06d146d.jpg",
            alt: "Asistente Cubrir puesto parte 5: preparación contractual y confirmación",
            caption: "Bloque Preparación contractual [21], observaciones [22] y botón Confirmar contratación [23].",
          },
          {
            type: "steps",
            items: [
              "Lea **Preparación contractual** [21]. Todos los apartados deben tener una marca verde.",
              "Añada observaciones si las hay [22].",
              "Pulse **Confirmar contratación** [23].",
            ],
          },
          {
            type: "table",
            title: "Si algún punto de Preparación contractual muestra un aviso",
            headers: ["Aviso en Preparación contractual", "Dónde se arregla"],
            rows: [
              ["Datos personales", "Ficha del candidato (3.3)"],
              ["Entidad", "Ajustes > Datos contractuales (15.6)"],
              ["Cargo", "Ajustes > Configuración de plantilla (15.3)"],
              ["Puesto y jornada", "Ajustes > Configuración de plantilla (15.4)"],
              ["Representante", "Ajustes > Datos contractuales (15.6). Debe estar vigente el día de la firma"],
              ["Condiciones contractuales", "Este mismo formulario"],
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "La persona está en **Personas > Trabajadores** y el puesto tiene una vacante menos.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Después de contratar",
            items: [
              "1. Genere el contrato en **Documentos pendientes** (14.1).",
              "2. Registre la capacitación inicial y la instrucción de SST en su ficha (5.4).",
            ],
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: [
              "La persona no aparece en el buscador: **Cubrir puesto** trabaja con los candidatos de su entidad. Regístrela primero (3.1) o use **+ Nuevo trabajador** (4.2).",
            ],
          },
        ],
      },
      {
        id: "4.2",
        numberLabel: "4.2",
        title: "Crear y contratar a la vez",
        where: "Plantilla > + Nuevo trabajador",
        purpose: "Contratar en un solo formulario a alguien que no está registrado en Candidatos.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/04-07_nuevo_trabajador_1_7d88f3cd.jpg",
            alt: "Formulario Nuevo trabajador parte 1: identidad",
            caption: "Parte 1: nombres, carné de identidad, nivel educacional y dirección particular [1]–[8].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Nombre***, **Primer apellido*** y **Segundo apellido**", ""],
              ["[2]", "**Carné de identidad***", "11 dígitos"],
              ["[3]", "**Fecha de nacimiento***", "Se rellena sola con el carné. Revísela"],
              ["[4]", "**Sexo**", ""],
              ["[5]", "**Estado civil** y **Nivel educacional**", ""],
              ["[6]", "**Máster / Doctor**", "Influye en el pago"],
              ["[7]", "**Color de piel**", ""],
              ["[8]", "**Dirección particular***", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-08_nuevo_trabajador_2_37ec02b5.jpg",
            alt: "Formulario Nuevo trabajador parte 2: contacto y puesto",
            caption: "Parte 2: ubicación, contacto, profesión, chequeos y selección del puesto [9]–[14].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[9]", "**Provincia*** y **Municipio***", "Primero la provincia"],
              ["[10]", "**Teléfono** y **Email**", ""],
              ["[11]", "**Profesión u oficio***", ""],
              ["[12]", "**Licencias de conducción**", ""],
              ["[13]", "**Chequeo Preempleo** y **Antecedentes Penales**", ""],
              ["[14]", "**Puesto***", "Solo aparecen puestos con vacantes"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-09_nuevo_trabajador_3_6ffc87cf.jpg",
            alt: "Formulario Nuevo trabajador parte 3: funciones y contrato",
            caption: "Parte 3: funciones del puesto y datos del contrato [15]–[23].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[15]", "**Funciones / contenido de trabajo**", "Aparecen al elegir el puesto"],
              ["[16]", "**Fecha de incorporación***", ""],
              ["[17]", "**Tipo de contrato***", ""],
              ["[18]", "**Inicio del contrato**", "Si lo deja vacío, se usa la fecha de incorporación"],
              ["[19]", "**Fin del contrato**", "Solo para tiempo determinado"],
              ["[20]", "**Fecha de firma***", ""],
              ["[21]", "**Lugar de firma***", ""],
              ["[22]", "**Forma de pago***", ""],
              ["[23]", "**Día / momento de pago**", ""],
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/04-10_nuevo_trabajador_4_785b7c8b.jpg",
                alt: "Formulario Nuevo trabajador parte 4: representante y retribución",
                caption: "Parte 4: Datos pendientes [24], Representante [25], condiciones retributivas [26] y pagos [27]–[28].",
              },
              {
                src: "/assets/aistudio/04-11_nuevo_trabajador_5_60773c52.jpg",
                alt: "Formulario Nuevo trabajador parte 5: otros pagos y total contractual",
                caption: "Parte 5: Otros pagos [29] y Total contractual [30].",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[24]", "**Datos pendientes**", "Lista de lo que falta"],
              ["[25]", "**Representante***", "Se muestra al poner la fecha de firma"],
              ["[26]", "**Condiciones retributivas**", "Solo lectura"],
              ["[27]", "**Pagos adicionales**", "**Añadir concepto**"],
              ["[28]", "**Condiciones laborales anormales**", "**Añadir concepto**"],
              ["[29]", "**Otros pagos**", "**Añadir concepto**"],
              ["[30]", "**Total contractual**", "Revíselo"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/04-12_nuevo_trabajador_6_90e3a619.jpg",
            alt: "Formulario Nuevo trabajador parte 6: resumen final y creación",
            caption: "Parte 6: Resumen de la contratación [31] y botón Crear trabajador [32].",
          },
          {
            type: "table",
            headers: ["N.º", "Elemento", "Acción"],
            rows: [
              ["[31]", "**Resumen de la contratación**", "Léalo completo"],
              ["[32]", "**Crear trabajador**", "Crea la persona, la asignación al puesto y el contrato"],
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La persona ocupa el puesto en **Plantilla**."],
          },
        ],
      },
      {
        id: "4.3",
        numberLabel: "4.3",
        title: "Incorporar a quien ya trabajaba en la entidad",
        where: "Plantilla > Migrar trabajador",
        purpose: "Pasar a SiteCorp a una persona contratada antes de usar la app.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/04-13_migrar_trabajador_1_f09662bb.jpg",
                alt: "Formulario Migrar trabajador parte 1: identificación y fecha de incorporación",
                caption: "Identificación [1], nombre y apellidos [2], datos personales [3], contacto [4] y fecha de incorporación [5].",
              },
              {
                src: "/assets/aistudio/04-14_migrar_trabajador_2_41e69548.jpg",
                alt: "Formulario Migrar trabajador parte 2: profesión, licencias y saldo de vacaciones",
                caption: "Datos profesionales [6], licencias [7], saldo de vacaciones [8], fecha de corte [9] y Crear trabajador [10].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Escriba la **Identificación*** [1], el **Nombre*** y el **Primer apellido*** [2].",
              "Complete los datos personales [3], de contacto [4] y profesionales [6].",
              "Ponga la **Fecha de incorporación*** [5]. Es el día en que empezó a trabajar en la entidad, porque de ahí sale su antigüedad.",
              "Añada las licencias de conducción si tiene [7].",
              "Si la persona trae vacaciones acumuladas, escriba el saldo [8] y la fecha en la que lo calculó [9].",
              "Pulse **Crear trabajador** [10].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Aparece en **Plantilla**, en **Pendientes de vinculación**. Siga con 4.4."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Para muchas personas a la vez, use la carga desde Excel (15.10).",
              "La persona se crea sin puesto, sin contrato y sin documentos.",
            ],
          },
        ],
      },
      {
        id: "4.4",
        numberLabel: "4.4",
        title: "Vincular a una persona con su puesto",
        where: "Plantilla, al final de la página",
        purpose: "Asignar su plaza y funciones en la plantilla a un trabajador migrado o pendiente.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/04-15_pendientes_de_vinculacion_c1a863c2.jpg",
                alt: "Tabla de trabajadores Pendientes de vinculación al final de Plantilla",
                caption: "Sección Pendientes de vinculación [1] y botón Vincular a plantilla [2].",
              },
              {
                src: "/assets/aistudio/04-16_vincular_a_plantilla_ad80eea1.jpg",
                alt: "Ventana Vincular a plantilla",
                caption: "Modo de asignación [1], puesto [2], funciones [3] y confirmación Vincular a plantilla [4].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Baje hasta **Pendientes de vinculación** [1].",
              "Pulse **Vincular a plantilla** [2].",
              "Elija **Selección Manual** o **Asignación Automática por Cargo/Área** [1].",
              "En la selección manual, elija el puesto [2] y las funciones [3].",
              "Pulse **Vincular a plantilla** [4].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La persona ocupa una plaza y ya no está en la lista de pendientes."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Vincular asigna el puesto. No crea contrato ni documentos, y no cambia la fecha de incorporación.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 5,
    id: "cap-5",
    title: "La ficha del trabajador",
    summary: "Búsqueda en la nómina de activos, edición de expediente, documentos digitales, capacitaciones, EPP y aptitud laboral.",
    guides: [
      {
        id: "5.1",
        numberLabel: "5.1",
        title: "Encontrar a una persona",
        where: "Personas > Trabajadores",
        purpose: "Localizar rápidamente a un trabajador activo y abrir su expediente.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/05-01_trabajadores_1145b752.jpg",
            alt: "Listado de Trabajadores activos",
            caption: "Buscador [1], botón Añadir filtro [2], acceso al trabajador [3] y etiquetas de estado [4].",
          },
          {
            type: "steps",
            items: [
              "Escriba el nombre, el carné o el código en el buscador [1], o use **Añadir filtro** [2].",
              "Pulse sobre la persona [3] para abrir su ficha.",
            ],
          },
          {
            type: "paragraph",
            text: "Las etiquetas [4] indican su situación. «Vinculado a plantilla» tiene puesto. «Pendiente de vinculación» no lo tiene (vea 4.4). «Ficha completa» significa que no faltan datos.",
          },
        ],
      },
      {
        id: "5.2",
        numberLabel: "5.2",
        title: "Consultar y corregir sus datos",
        where: "Personas > Trabajadores > ficha > Resumen",
        purpose: "Navegar por las seis pestañas de la ficha y actualizar datos personales, profesionales o laborales.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/05-02_ficha_resumen_d9f675f8.jpg",
            alt: "Pestaña Resumen de la ficha del trabajador",
            caption: "Seis pestañas [1], edición de datos personales [2] e información profesional [3], Cambiar de puesto [4] y Dar de baja [5].",
          },
          {
            type: "paragraph",
            text: "La ficha tiene seis pestañas [1]:",
          },
          {
            type: "table",
            headers: ["Pestaña", "Qué contiene"],
            rows: [
              ["**Resumen**", "Datos personales, profesionales y laborales"],
              ["**Contratación**", "Contrato, anexos y pluriempleo (capítulo 6)"],
              ["**Documentos**", "Expediente digital (5.3)"],
              ["**Información adicional**", "Capacitaciones, EPP y aptitud (5.4 a 5.6)"],
              ["**Vacaciones**", "Saldo y períodos (capítulo 9)"],
              ["**Certificados médicos**", "Certificados y modelo SC-4-04 (capítulo 10)"],
            ],
          },
          {
            type: "paragraph",
            text: "Para corregir un dato, pulse el lápiz de **Datos personales** [2] o el de **Información profesional** [3].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/05-03_ficha_datos_laborales_dfccb443.jpg",
                alt: "Bloque Datos laborales en la ficha del trabajador",
                caption: "Antigüedad y pago académico [1], puesto y salario [2] y jornada [3].",
              },
              {
                src: "/assets/aistudio/05-04_ficha_trayectoria_7fb85ed7.jpg",
                alt: "Horario y Trayectoria laboral en la ficha del trabajador",
                caption: "Horario del puesto [1] y Trayectoria laboral [2] con los puestos ocupados.",
              },
            ],
          },
          {
            type: "paragraph",
            text: "En **Datos laborales** se ve la antigüedad y el pago académico [1], el puesto y el salario [2] y la jornada [3]. Más abajo están el horario [1] y la **Trayectoria laboral** [2], con los puestos que ha tenido.",
          },
          {
            type: "paragraph",
            text: "Estos datos no se escriben aquí. Para modificarlos use **Cambiar de puesto** [4] (guía 6.1), **Dar de baja** [5] (guía 7.1) o **Ajustes**.",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Pregunta habitual: ¿por qué «Salario base» y «Retribución total contractual» son distintos?",
            items: [
              "El primero es el importe actual de la escala. El segundo es el que está firmado. Se igualan al formalizar el anexo pendiente (6.3).",
            ],
          },
        ],
      },
      {
        id: "5.3",
        numberLabel: "5.3",
        title: "Guardar documentos en el expediente",
        where: "Ficha > pestaña Documentos",
        purpose: "Subir documentos escaneados del trabajador y descargar los generados por el sistema.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/05-05_ficha_documentos_459f9101.jpg",
                alt: "Pestaña Documentos del trabajador",
                caption: "Botón Añadir documento [1], etiqueta Generado [2], acciones ver [3], descargar [4] y eliminar [5].",
              },
              {
                src: "/assets/aistudio/05-06_anadir_documento_4bbba05a.jpg",
                alt: "Ventana Añadir documento al expediente",
                caption: "Tipo de documento [1], selector de archivo [2], descripción [3] y botón Subir documento [4].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Pulse **Añadir documento** [1].",
              "Elija el **Tipo de documento*** [1].",
              "Seleccione el **Archivo*** [2]. Se admiten PDF, DOC, DOCX, JPG, JPEG y PNG de hasta 10 MB.",
              "Añada una descripción si ayuda a reconocerlo [3].",
              "Pulse **Subir documento** [4].",
            ],
          },
          {
            type: "paragraph",
            text: "En cada documento puede verlo [3], descargarlo [4] o eliminarlo [5]. El ojo solo aparece en algunos formatos, como PDF. La etiqueta **Generado** [2] indica que lo creó SiteCorp a partir de una plantilla.",
          },
        ],
      },
      {
        id: "5.4",
        numberLabel: "5.4",
        title: "Registrar una capacitación recibida",
        where: "Ficha > pestaña Información adicional",
        purpose: "Dejar constancia de la capacitación inicial o de una recibida fuera del calendario.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/05-07_informacion_adicional_1_8892a0c7.jpg",
            alt: "Pestaña Información adicional: capacitaciones recibidas",
            caption: "Botones + Capacitación general [1] y Capacitación SST [2], filtro [3] y tabla de registros [4].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/05-09_capacitacion_general_recibida_e5e72445.jpg",
                alt: "Ventana Registrar capacitación general recibida",
                caption: "Capacitación general: tema [1], nombre [2], fecha [3], observaciones [4] y Guardar como Recibida [5].",
              },
              {
                src: "/assets/aistudio/05-10_capacitacion_sst_recibida_3d1c41f3.jpg",
                alt: "Ventana Registrar capacitación SST recibida",
                caption: "Capacitación SST: tema [1], nombre [2], fecha [3], observaciones [4] y Guardar capacitación SST [5].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija el tipo: **+ Capacitación general** [1] para temas del área, o **Capacitación SST** [2] para seguridad según el cargo.",
              "Elija el tema [1] o déjelo en «Especificar… manualmente».",
              "Revise el nombre [2] y la fecha de recepción [3].",
              "Añada observaciones [4], por ejemplo quién la impartió.",
              "Pulse **Guardar como Recibida** [5] (en capacitación general) o **Guardar capacitación SST** [5] (en SST).",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "Aparece en la tabla [4] con el estado «Recibida». Puede filtrar por **General** o **SST** [3].",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Para una sesión con varias personas",
            items: [
              "Registre la asistencia desde **Capacitación** (12.4). Se anota en todas las fichas a la vez.",
            ],
          },
        ],
      },
      {
        id: "5.5",
        numberLabel: "5.5",
        title: "Registrar la entrega de un EPP",
        where: "Ficha > Información adicional > Registrar entrega EPP",
        purpose: "Documentar la entrega de equipos de protección personal directamente en la ficha del trabajador.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/05-08_informacion_adicional_2_4afbc909.jpg",
                alt: "Pestaña Información adicional: EPP y aptitud laboral",
                caption: "Botones Registrar entrega EPP [1] y Actualizar aptitud [3] con sus listas [2] y [4].",
              },
              {
                src: "/assets/aistudio/05-11_entrega_epp_cb03909e.jpg",
                alt: "Ventana Registrar entrega de EPP al trabajador",
                caption: "Equipo [1], fecha [2], cantidad [3], estado [4], reposición [5], confirmación [6], talla/lote [7] y Registrar entrega [8].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Pulse **Registrar entrega EPP** [1] y elija el equipo [1]. Si no aparece, créelo antes en el catálogo (13.4).",
              "Ponga la fecha [2] y la cantidad [3].",
              "Elija el estado de la entrega [4] y, si la conoce, la fecha de la próxima reposición [5].",
              "Marque **Confirmación nominal firmada por el trabajador** [6] solo si ha firmado. La casilla viene marcada.",
              "Anote la talla o el lote [7] y pulse **Registrar entrega** [8].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El equipo aparece en la lista de la ficha [2] y en **SST > EPP**."],
          },
        ],
      },
      {
        id: "5.6",
        numberLabel: "5.6",
        title: "Actualizar la aptitud laboral",
        where: "Ficha > Información adicional > Actualizar aptitud",
        purpose: "Registrar la conclusión del chequeo médico ocupacional y su próxima fecha.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/05-12_aptitud_0eb02360.jpg",
            alt: "Ventana Actualizar aptitud laboral",
            caption: "Tipo de chequeo [1], estado [2], fechas [3]–[4], restricciones [5], observaciones [6] y Guardar aptitud [7].",
          },
          {
            type: "steps",
            items: [
              "Pulse **Actualizar aptitud** [3] y elija el tipo de chequeo [1] y el estado de aptitud [2].",
              "Ponga la fecha de evaluación [3] y la del próximo chequeo [4].",
              "Si hay restricciones, escríbalas en términos de trabajo [5]. Ejemplo: «No levantar más de 10 kg».",
              "Añada observaciones si las hay [6] y pulse **Guardar aptitud** [7].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El estado aparece en la ficha [4]."],
          },
          {
            type: "callout",
            variant: "warning",
            title: "No escriba diagnósticos ni enfermedades",
            items: ["Este apartado solo guarda la conclusión para el trabajo."],
          },
        ],
      },
    ],
  },
  {
    number: 6,
    id: "cap-6",
    title: "Contratos y cambios",
    summary: "Cambios de puesto, anexos, formalización de firmas, cambios de tipo de contrato, pluriempleo y control de vencimientos.",
    introBlocks: [
      {
        type: "table",
        title: "Elija la operación",
        headers: ["Qué cambia", "Qué usar", "Resultado"],
        rows: [
          ["El puesto o el cargo", "Cambiar de puesto (6.1)", "Nueva asignación y, si cambian las condiciones, un anexo"],
          ["La forma de pago, el lugar, la jornada, el horario o los pagos adicionales", "Nuevo anexo (6.2)", "El contrato sigue y se le añade el anexo"],
          ["El tipo de contrato", "Cambiar contrato (6.4)", "Se cierra el contrato y se crea otro"],
          ["Se suma un segundo puesto", "Pluriempleo (6.5)", "Dos contratos en la misma ficha"],
          ["El salario de un grupo completo", "Ajustes > Escala salarial (15.2)", "Un anexo pendiente por cada trabajador afectado"],
        ],
      },
    ],
    guides: [
      {
        id: "6.1",
        numberLabel: "6.1",
        title: "Cambiar a una persona de puesto",
        where: "Ficha > Resumen > Cambiar de puesto",
        purpose: "Trasladar o promover a un trabajador activo a otro puesto disponible de la entidad.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/06-09_cambiar_puesto_1_7fb4f627.jpg",
                alt: "Ventana Cambiar de puesto parte 1: situación actual y nuevo puesto",
                caption: "Situación actual [1], Nuevo puesto* [2], funciones [3] y Fecha efectiva* [4].",
              },
              {
                src: "/assets/aistudio/06-10_cambiar_puesto_2_5d3ad227.jpg",
                alt: "Ventana Cambiar de puesto parte 2: motivo y confirmación",
                caption: "Motivo [5], observaciones [6] y botón Confirmar cambio de puesto [7].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Lea la **Situación actual** [1] y confirme que es la persona correcta.",
              "Elija el **Nuevo puesto*** [2] y sus funciones [3].",
              "Ponga la **Fecha efectiva*** [4]. Es el primer día en el puesto nuevo. El anterior termina el día antes.",
              "Escriba el motivo [5] y las observaciones [6].",
              "Pulse **Confirmar cambio de puesto** [7].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "La **Trayectoria laboral** muestra el puesto nuevo como «Actual». Si cambiaron el salario u otras condiciones, habrá un anexo pendiente en la pestaña **Contratación**. Formalícelo en 6.3.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Después del cambio",
            items: [
              "Registre la capacitación y la instrucción de SST del nuevo cargo. La app mostrará el aviso en **Resumen**.",
            ],
          },
        ],
      },
      {
        id: "6.2",
        numberLabel: "6.2",
        title: "Registrar un anexo",
        where: "Ficha > pestaña Contratación",
        purpose: "Modificar condiciones del contrato sin hacer uno nuevo.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/06-01_ficha_contratacion_f82739a5.jpg",
                alt: "Pestaña Contratación: botones principales y contrato vigente",
                caption: "Pluriempleo [1], Contrato vigente [2], Cambiar contrato [3] y aviso de diferencia operativa [4].",
              },
              {
                src: "/assets/aistudio/06-02_contratos_y_anexos_95e78ca2.jpg",
                alt: "Comparativa Estado operativo actual vs Condiciones contractuales formalizadas",
                caption: "Estado operativo actual [1], condiciones formalizadas [2], anexo pendiente [3] y Nuevo anexo [4].",
              },
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-03_contratos_registrados_9e365e3b.jpg",
            alt: "Bloque Contratos registrados e Histórico contractual",
            caption: "Botón Nuevo anexo [1], estados Formalizado [2] y Pendiente de formalizar [3], Regenerar [4], Descargar [5] e Histórico [6].",
          },
          {
            type: "subheading",
            text: "Antes, lea la pestaña",
          },
          {
            type: "bullets",
            items: [
              "**Contrato vigente** [2] es lo firmado, con los anexos ya formalizados.",
              "**Estado operativo actual** [1] es el puesto y el salario que marca la escala hoy.",
              "**Condiciones contractuales formalizadas** [2] es lo que consta en papel.",
              "Si no coinciden, la app lo explica [4] y muestra el anexo que falta por firmar [3].",
            ],
          },
          {
            type: "subheading",
            text: "Pasos",
          },
          {
            type: "steps",
            items: [
              "Baje hasta **Contratos registrados** y pulse **Nuevo anexo** [1] (también visible más arriba).",
              "Rellene únicamente lo que cambia según las tres partes del formulario; el resto ya aparece con los valores actuales.",
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-04_nuevo_anexo_1_aff50087.jpg",
            alt: "Formulario Nuevo anexo parte 1: motivo, fecha y forma de pago",
            caption: "Parte 1: motivo, fecha efectiva, descripción, pago, lugar y horas diarias [1]–[5].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Motivo***", ""],
              ["[2]", "**Fecha efectiva***", "Desde cuándo se aplica"],
              ["[3]", "**Descripción del motivo**", ""],
              ["[4]", "**Forma de pago** y **Día / momento de pago**", ""],
              ["[5]", "**Lugar de trabajo** y **Horas diarias**", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-05_nuevo_anexo_2_46b85f36.jpg",
            alt: "Formulario Nuevo anexo parte 2: horas, horario y conceptos adicionales",
            caption: "Parte 2: horas semanales/mensuales, horario y pagos adicionales [6]–[10].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[6]", "**Horas semanales** y **mensuales**", ""],
              ["[7]", "**Horario**", ""],
              ["[8], [9] y [10]", "**Pagos adicionales**, **Condiciones laborales anormales** y **Otros pagos**", "**Añadir concepto**"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-06_nuevo_anexo_3_012c2374.jpg",
            alt: "Formulario Nuevo anexo parte 3: total contractual y creación",
            caption: "Parte 3: total contractual [11], aviso de cambios [12], Formalizar ahora [13], observaciones [14] y Crear anexo pendiente [15].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[11]", "**Total contractual**", "Revíselo"],
              ["[12]", "Aviso «Todavía no hay cambios»", "Desaparece cuando modifica algo"],
              ["[13]", "**Formalizar ahora**", "Márquelo si ya tiene la firma"],
              ["[14]", "**Observaciones**", ""],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Crear anexo pendiente** [15]."],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "El anexo aparece en **Contratos registrados** como «Pendiente de formalizar» [3] o «Formalizado» [2].",
            ],
          },
          {
            type: "callout",
            variant: "error",
            title: "Errores frecuentes",
            items: [
              "El botón está apagado: no ha cambiado ninguna condición.",
              "No puede editar el cargo, el puesto ni el salario de escala: se cambian en 6.1 y 15.2.",
            ],
          },
        ],
      },
      {
        id: "6.3",
        numberLabel: "6.3",
        title: "Formalizar un anexo pendiente",
        where: "Ficha > Contratación > Contratos registrados > pulse el anexo",
        purpose: "Registrar la fecha, el lugar y el representante que suscribe el anexo para dejar el cambio en firme.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/06-07_formalizar_anexo_1_ff001983.jpg",
                alt: "Ventana Formalizar anexo parte 1: comparativa de condiciones",
                caption: "Motivo y fecha [1] y comparativa antes / después [2].",
              },
              {
                src: "/assets/aistudio/06-08_formalizar_anexo_2_c7536de4.jpg",
                alt: "Ventana Formalizar anexo parte 2: firma, representante y confirmación",
                caption: "Fecha y lugar de firma [3]–[4], representante [5], datos pendientes [6], Formalizar anexo [7] y Cancelar anexo pendiente [8].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Lea el motivo y la fecha [1].",
              "Compare las condiciones de antes y después [2].",
              "Ponga la **Fecha de firma*** [3] y el **Lugar de firma*** [4].",
              "Compruebe el representante [5].",
              "Revise la lista [6]. Cada círculo naranja es un dato que falta.",
              "Pulse **Formalizar anexo** [7].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El anexo dice «Formalizado» y el salario contractual ya incluye el cambio."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Un anexo formalizado no se borra. Si hay un error, registre otro anexo posterior.",
              "**Cancelar anexo pendiente** [8] descarta el anexo. Para salir sin hacer nada pulse **Cerrar**.",
              "**Documento del contrato.** En el bloque **Contratos registrados** puede pulsar **Regenerar documento** [4] o **Descargar** [5]. Debajo está el **Histórico contractual** [6], con todos los cambios en orden de fecha.",
            ],
          },
        ],
      },
      {
        id: "6.4",
        numberLabel: "6.4",
        title: "Cambiar el tipo de contrato",
        where: "Ficha > Contratación > Cambiar contrato",
        purpose: "Cerrar un contrato vigente (por ejemplo, de tiempo determinado) y abrir otro (por ejemplo, indeterminado).",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/06-11_cambiar_contrato_1_3e562990.jpg",
            alt: "Formulario Cambiar contrato parte 1: contrato actual y datos del nuevo",
            caption: "Parte 1: contrato actual [1], nuevo tipo [2], fechas [3]–[5], lugar [6] y forma de pago [7]–[8].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Contrato actual**", "Solo lectura. Confirme que es el que quiere cerrar"],
              ["[2]", "**Nuevo tipo de contrato***", ""],
              ["[3]", "**Fecha efectiva***", "Inicio del contrato nuevo"],
              ["[4]", "**Finalización prevista**", "Solo para tiempo determinado"],
              ["[5], [6] y [7]", "**Fecha de firma***, **Lugar de firma*** y **Forma de pago***", ""],
              ["[8]", "**Día / momento de pago**", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-12_cambiar_contrato_2_7e3c4607.jpg",
            alt: "Formulario Cambiar contrato parte 2: datos precargados y representante",
            caption: "Parte 2: aviso precargado [9], datos pendientes [10], representante [11] y pagos [12]–[13].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[9]", "Aviso de datos precargados", "Vienen del contrato anterior. Revíselos"],
              ["[10]", "**Datos pendientes**", "Lo que falta por completar"],
              ["[11]", "**Representante***", "Se muestra al poner la fecha de firma"],
              ["[12] y [13]", "**Pagos adicionales** y **Condiciones laborales anormales**", ""],
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/06-13_cambiar_contrato_3_8fd75061.jpg",
                alt: "Formulario Cambiar contrato parte 3: otros pagos y observaciones",
                caption: "Parte 3: Otros pagos [14], Observaciones [15] y comienzo del resumen [16].",
              },
              {
                src: "/assets/aistudio/06-14_cambiar_contrato_4_953e8033.jpg",
                alt: "Formulario Cambiar contrato parte 4: confirmación",
                caption: "Parte 4: confirmación final mediante Confirmar cambio de contrato [17].",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[14]", "**Otros pagos**", ""],
              ["[15]", "**Observaciones**", ""],
              ["[16]", "**Resumen del nuevo contrato**", "Revíselo antes de confirmar"],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Confirmar cambio de contrato** [17]."],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El nuevo contrato es el vigente y el anterior queda en el histórico. El puesto y el salario no cambian."],
          },
        ],
      },
      {
        id: "6.5",
        numberLabel: "6.5",
        title: "Añadir un segundo contrato (pluriempleo)",
        where: "Ficha > Contratación > Pluriempleo",
        purpose: "Formalizar un segundo puesto y segundo contrato dentro de la misma ficha de trabajador.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/06-15_pluriempleo_1_1c859e13.jpg",
            alt: "Formulario Pluriempleo parte 1: segundo puesto y contrato",
            caption: "Parte 1: segundo puesto [1], funciones [2] y condiciones contractuales [3]–[9].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Segundo puesto***", "Tiene que ser distinto del actual"],
              ["[2]", "**Funciones / contenido de trabajo**", "Aparecen al elegir el puesto"],
              ["[3]", "**Incorporación al puesto***", ""],
              ["[4]", "**Inicio del contrato**", "Vacío = fecha de incorporación"],
              ["[5]", "**Tipo de contrato***", ""],
              ["[6], [7] y [8]", "**Fecha de firma***, **Lugar de firma*** y **Forma de pago***", ""],
              ["[9]", "**Día / momento de pago**", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/06-16_pluriempleo_2_d32cc593.jpg",
            alt: "Formulario Pluriempleo parte 2: datos pendientes, representante y pagos",
            caption: "Parte 2: datos pendientes [10], representante [11] y bloques de pagos [12]–[14].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[10]", "**Datos pendientes**", ""],
              ["[11]", "**Representante***", ""],
              ["[12], [13] y [14]", "**Pagos adicionales**, **Condiciones laborales anormales** y **Otros pagos**", "Se activan al elegir el puesto"],
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/06-17_pluriempleo_3_9c9609b8.jpg",
                alt: "Formulario Pluriempleo parte 3: observaciones y resumen",
                caption: "Parte 3: Observaciones [15] y comienzo del resumen del segundo contrato [16].",
              },
              {
                src: "/assets/aistudio/06-18_pluriempleo_4_e3c5b828.jpg",
                alt: "Formulario Pluriempleo parte 4: formalización",
                caption: "Parte 4: confirmación mediante Formalizar segundo contrato [17].",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[15]", "**Observaciones**", ""],
              ["[16]", "**Resumen del segundo contrato**", "Léalo completo antes de confirmar"],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Formalizar segundo contrato** [17]."],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["La persona tiene dos contratos en una sola ficha. No la registre otra vez como trabajador."],
          },
        ],
      },
      {
        id: "6.6",
        numberLabel: "6.6",
        title: "Controlar los vencimientos",
        where: "Resumen > Contratos vigentes > Ver vencimientos",
        purpose: "Revisar los contratos por tiempo determinado vencidos o próximos a vencer.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/06-19_vencimientos_a7d8c184.jpg",
            alt: "Pantalla de Vencimientos de contratos",
            caption: "Tarjetas de estado [1], filtros [2], lista de contratos [3] y aviso informativo [4].",
          },
          {
            type: "steps",
            items: [
              "Mire las tarjetas [1]: **Requieren atención**, **Vencidos**, **Vence hoy**, **Próximos 7 días**, **8 a 15 días** y **16 a 30 días**.",
              "Filtre por persona, estado, área, cargo o puesto [2].",
              "Revise la lista [3] y decida qué hacer en cada caso: si la persona continúa, use **Cambiar contrato** (6.4); si termina, use **Dar de baja** (7.1).",
            ],
          },
          {
            type: "callout",
            variant: "warning",
            title: "SiteCorp avisa, pero no actúa por su cuenta",
            items: [
              "Como indica el aviso [4], al llegar la fecha la persona sigue activa y ocupa su plaza hasta que alguien haga el cambio.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 7,
    id: "cap-7",
    title: "Bajas, reingresos y registro",
    summary: "Bajas inmediatas o programadas, reincorporación de ex trabajadores y control en el Registro de Altas y Bajas.",
    guides: [
      {
        id: "7.1",
        numberLabel: "7.1",
        title: "Dar de baja",
        where: "Ficha > Resumen > Dar de baja",
        purpose: "Registrar la terminación de la relación laboral y liberar la plaza correspondiente.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/07-01_dar_de_baja_1_d23a513e.jpg",
            alt: "Ventana Dar de baja parte 1",
            caption: "Aviso superior [1], datos del trabajador [2], Fecha efectiva de baja* [3] y Motivo de baja* [4].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/07-02_motivos_de_baja_f4540dfc.jpg",
                alt: "Desplegable de motivos de baja",
                caption: "Lista desplegable de motivos de baja [1].",
              },
              {
                src: "/assets/aistudio/07-03_dar_de_baja_2_250c9af2.jpg",
                alt: "Ventana Dar de baja parte 2: observaciones y confirmación",
                caption: "Campo Observaciones [5] y botón Confirmar baja [6].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Lea el aviso [1] y confirme que es la persona correcta [2].",
              "Ponga la **Fecha efectiva de baja*** [3]. Es el último día trabajado.",
              "Elija el **Motivo de baja*** [4]. La lista [1] incluye renuncia, fin de contrato, despido, mutuo acuerdo, jubilación, fallecimiento, invalidez y otros. Desplácela para verlos todos; si elige «Otro», escriba el detalle en **Especificar motivo de baja***.",
              "Añada observaciones [5].",
              "Pulse **Confirmar baja** [6] (si indica una fecha futura, el botón mostrará **Programar baja** y el trabajador seguirá activo hasta esa fecha).",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "La persona está en **Personas > Reingresos**, el puesto tiene una vacante más y **Altas y Bajas** muestra la fecha.",
            ],
          },
          {
            type: "callout",
            variant: "warning",
            title: "Atención",
            items: [
              "Si la fecha es hoy o anterior, la baja se aplica en ese momento.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Nadie se borra. Se conservan el historial, los contratos y los documentos.",
            ],
          },
        ],
      },
      {
        id: "7.2",
        numberLabel: "7.2",
        title: "Reincorporar a una persona",
        where: "Personas > Reingresos",
        purpose: "Volver a contratar a alguien que ya trabajó en la entidad conservando su expediente.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/07-04_reingresos_e81b363c.jpg",
            alt: "Listado de Reingresos",
            caption: "Buscador [1], filtros [2] y listado de personas dadas de baja disponibles para reingreso [3].",
          },
          {
            type: "steps",
            items: [
              "Busque a la persona por nombre, carné o código [1]. También puede filtrar [2].",
              "En la fila de la persona [3], pulse **Ver expediente** si necesita consultar su historial o **Reingresar** para iniciar la reincorporación.",
              "En la ventana **Reincorporar trabajador**, seleccione el **Nuevo puesto*** (solo se muestran puestos con vacantes disponibles), sus **Funciones / contenido de trabajo** y la **Fecha de reincorporación*** (debe ser posterior a la última fecha de baja).",
              "Complete los datos según el cargo: para un puesto ordinario indique **Tipo de contrato***, **Inicio del contrato***, **Fin del contrato** (si es determinado), **Fecha de firma***, **Lugar de firma***, **Forma de pago***, **Día / momento de pago**, **Representante que suscribe el contrato*** y conceptos retributivos (**Añadir concepto**). Si el cargo es *Especialista Principal*, complete los datos de Resolución; si es *Cuadro* o *Director*, basta la fecha de reincorporación.",
              "Pulse **Confirmar reincorporación** (o **Confirmar reincorporación y Resolución** en *Especialista Principal*).",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "No cree un trabajador nuevo",
            items: [
              "Con el reingreso recupera su expediente, y **Altas y Bajas** lo anota como «Reincorporación».",
            ],
          },
        ],
      },
      {
        id: "7.3",
        numberLabel: "7.3",
        title: "Registro de Altas y Bajas",
        where: "Ajustes > Altas y Bajas",
        purpose: "Consultar todos los períodos laborales y exportar el modelo oficial.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/07-05_altas_y_bajas_1_32e22d68.jpg",
                alt: "Registro de Altas y Bajas parte superior: cifras, pestañas y exportación",
                caption: "Cifras [1], pestañas [2], buscador [3], filtros [4] y botón Exportar Excel (17 columnas) [5].",
              },
              {
                src: "/assets/aistudio/07-06_altas_y_bajas_2_b31a03bb.jpg",
                alt: "Registro de Altas y Bajas parte inferior: tabla y paginación",
                caption: "Tabla de períodos [1], lápiz junto a procedencia «Sin especificar» [2] y paginación [3].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Revise las cifras [1].",
              "Elija una pestaña [2]. **Datos incompletos** reúne lo que falta por rellenar.",
              "Busque a una persona [3] o filtre por origen, motivo y fechas [4].",
              "Recorra la tabla [1] y cambie de página abajo [3].",
            ],
          },
          {
            type: "subheading",
            text: "Completar la procedencia",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/07-07_completar_procedencia_2f72fbc2.jpg",
            alt: "Edición en línea de la procedencia en Altas y Bajas",
            caption: "Campo editable de procedencia [1] y botón de verificación para guardar [2].",
          },
          {
            type: "steps",
            items: [
              "Pulse el lápiz junto a «Sin especificar» [2].",
              "Escriba de dónde viene la persona [1]. Ejemplo: traslado o sector estatal.",
              "Pulse la marca de verificación [2]. La **X** descarta el cambio.",
            ],
          },
          {
            type: "paragraph",
            text: "**Exportar:** pulse **Exportar Excel (17 columnas)** [5].",
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Cada fila es un período. Quien fue dado de baja y volvió aparece dos veces.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 8,
    id: "cap-8",
    title: "Plantilla",
    summary: "Consulta de plazas autorizadas, ocupadas y vacantes, y exportación del modelo oficial Anexo 14B.",
    guides: [
      {
        id: "8.1",
        numberLabel: "8.1",
        title: "Consultar plazas y vacantes",
        where: "Menú > Plantilla",
        purpose: "Visualizar todas las plazas organizadas por área y puesto.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/08-01_plantilla_cbd5d2db.jpg",
                alt: "Pantalla Plantilla con tarjetas resumen y cabecera",
                caption: "Tarjetas [1], Añadir filtro [2], bloque por área y puesto [3], Configurar estructura [4] y Exportar Anexo14B [5].",
              },
              {
                src: "/assets/aistudio/08-02_plantilla_puestos_9c3099f2.jpg",
                alt: "Detalle de puestos y plazas ocupadas o vacantes en Plantilla",
                caption: "Cabecera de plazas autorizadas/ocupadas/vacantes [1], enlace a la ficha del ocupante [2] y etiqueta VACANTE [3].",
              },
            ],
          },
          {
            type: "bullets",
            items: [
              "Las tarjetas [1] muestran trabajadores activos, plazas, ocupados y vacantes.",
              "La tabla está agrupada por área. Cada bloque [3] es un puesto, y cada fila, una plaza.",
              "La cabecera del puesto [1] indica cuántas plazas hay autorizadas, ocupadas y vacantes.",
              "Pulse el nombre de una persona [2] para abrir su ficha.",
              "**VACANTE** [3] es una plaza libre. Se cubre desde **Contratación** (4.1).",
              "**Añadir filtro** [2] reduce la lista.",
            ],
          },
        ],
      },
      {
        id: "8.2",
        numberLabel: "8.2",
        title: "Exportar el Anexo 14B",
        where: "Menú > Plantilla > Exportar Anexo14B",
        purpose: "Generar el archivo descargable con la plantilla oficial de la entidad.",
        blocks: [
          {
            type: "steps",
            items: [
              "En **Plantilla**, pulse **Exportar Anexo14B** [5].",
              "Abra el archivo descargado y revise que estén todas las áreas y ocupantes.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Para cambiar áreas, cargos o plazas",
            items: [
              "Pulse **Configurar estructura** [4] y siga 15.3 y 15.4.",
            ],
          },
        ],
      },
    ],
  },
]
