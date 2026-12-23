import type { EntityChapter } from "./entity-manual-types"

export const ENTITY_CHAPTERS_15_TO_19: EntityChapter[] = [
  {
    number: 15,
    id: "cap-15",
    title: "Ajustes",
    summary: "Configuración estructural, salarial, contractual, feriados, plantillas documentales, documentos rectores y carga inicial.",
    introBlocks: [
      {
        type: "callout",
        variant: "warning",
        title: "Los cambios de Ajustes afectan a toda la entidad",
        items: ["Si no está seguro, consulte antes al administrador de su entidad."],
      },
    ],
    guides: [
      {
        id: "15.1",
        numberLabel: "15.1",
        title: "Qué hay en cada tarjeta",
        where: "Menú > Ajustes",
        purpose: "Conocer todas las tarjetas disponibles dentro de Ajustes y el orden recomendado si empieza de cero.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-01_ajustes_1_283d0ef0.jpg",
                alt: "Pantalla Ajustes parte superior: Organización, Personal, Salarios y Calendario",
                caption: "Opciones del menú lateral [1]–[11] y primer bloque de tarjetas de Ajustes.",
              },
              {
                src: "/assets/aistudio/15-02_ajustes_2_b187168c.jpg",
                alt: "Pantalla Ajustes parte inferior: Documentación, Control de Acceso y Ayuda",
                caption: "Segundo bloque de tarjetas de Ajustes.",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Tarjeta", "Guía"],
            rows: [
              ["1", "**Configuración de plantilla**", "15.3 y 15.4"],
              ["2", "**Funciones / contenido de trabajo**", "15.5"],
              ["3", "**Carga inicial de trabajadores**", "15.10"],
              ["4", "**Altas y Bajas**", "7.3"],
              ["5", "**Escala salarial**", "15.2"],
              ["6", "**Escala de pago de antigüedad**", "15.7"],
              ["7", "**Calendario anual**", "15.8"],
              ["8", "**Datos contractuales**", "15.6"],
              ["9", "**Plantillas documentales**", "15.9"],
              ["10", "**Documentos rectores**", "15.11"],
              ["11", "**Usuarios**", "16.2"],
              ["12", "**Roles y permisos**", "16.1"],
              ["13", "**Manual de usuario**", "Este manual"],
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Si está empezando de cero",
            items: [
              "Configure en este orden: escala salarial, áreas, cargos, puestos, funciones, datos contractuales, antigüedad, calendario y plantillas documentales.",
            ],
          },
        ],
      },
      {
        id: "15.2",
        numberLabel: "15.2",
        title: "Escala salarial",
        where: "Ajustes > Escala salarial",
        purpose: "Consultar el régimen salarial y crear grupos o modificar importes cuando el régimen es empresarial.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/15-03_escala_salarial_738f1cdb.jpg",
            alt: "Pantalla Escala salarial con régimen y grupos",
            caption: "Régimen [1], + Añadir grupo salarial [2], Cambiar salario [3] y Ver historial [4].",
          },
          {
            type: "paragraph",
            text: "Mire el **Régimen** [1]. Si dice **EMPRESARIAL**, la escala es de su entidad y puede modificarla. Si dice **PRESUPUESTADA**, usa la escala general y no se cambia desde aquí.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-04_anadir_grupo_salarial_820fd20f.jpg",
                alt: "Ventana Añadir grupo salarial",
                caption: "Salario* en CUP [1], fecha Vigente desde* [2] y Guardar [3].",
              },
              {
                src: "/assets/aistudio/15-05_cambiar_salario_52828216.jpg",
                alt: "Ventana Cambiar salario de un grupo",
                caption: "Nuevo importe* [1], Fecha efectiva* [2], trabajadores afectados [3] y Confirmar cambio salarial [4].",
              },
            ],
          },
          {
            type: "subheading",
            text: "Añadir un grupo",
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Añadir grupo salarial** [2].",
              "Escriba el **Salario*** mensual en CUP [1] y la fecha **Vigente desde*** [2].",
              "Pulse **Guardar** [3].",
            ],
          },
          {
            type: "subheading",
            text: "Cambiar un salario",
          },
          {
            type: "steps",
            items: [
              "Pulse **Cambiar salario** [3] en el grupo.",
              "Escriba el **Nuevo importe*** [1] y la **Fecha efectiva*** [2].",
              "Lea cuántos trabajadores afecta [3]. Se preparará un anexo pendiente para cada uno.",
              "Pulse **Confirmar cambio salarial** [4].",
              "Formalice los anexos (6.3).",
            ],
          },
          {
            type: "paragraph",
            text: "**Ver historial** [4] muestra los importes anteriores.",
          },
        ],
      },
      {
        id: "15.3",
        numberLabel: "15.3",
        title: "Áreas y cargos",
        where: "Ajustes > Configuración de plantilla",
        purpose: "Definir la estructura de áreas y subáreas, y configurar los cargos con su grupo salarial y categoría.",
        blocks: [
          {
            type: "subheading",
            text: "Áreas",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-06_areas_b477f8ac.jpg",
                alt: "Pestaña Áreas en Configuración de plantilla",
                caption: "Pestaña Áreas [1], + Nueva área [2] y botón Subárea [3].",
              },
              {
                src: "/assets/aistudio/15-07_nueva_area_7445c171.jpg",
                alt: "Ventana Nueva área",
                caption: "Nombre* [1], orden [2], Área superior [3] y Crear área [4].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "En la pestaña **Áreas** [1], pulse **+ Nueva área** [2].",
              "Escriba el **Nombre*** [1] y el orden en que debe aparecer [2].",
              "Deje el **Área superior** [3] vacía si es un área principal. Pulse **Crear área** [4].",
              "Para un área dentro de otra, pulse **Subárea** [3].",
            ],
          },
          {
            type: "subheading",
            text: "Cargos",
          },
          {
            type: "paragraph",
            text: "El cargo dice qué se hace y cuánto se paga. El puesto dice dónde, en qué horario y cuántas personas.",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-08_cargos_91d6dbbe.jpg",
            alt: "Pestaña Cargos en Configuración de plantilla",
            caption: "Pestaña Cargos [1] y botón + Nuevo cargo [2].",
          },
          {
            type: "paragraph",
            text: "En la pestaña **Cargos** [1], pulse **+ Nuevo cargo** [2] y rellene las tres partes del formulario:",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-09_nuevo_cargo_1_2cdfc562.jpg",
            alt: "Formulario Nuevo cargo parte 1: identificación y área",
            caption: "Parte 1: nombre, orden, área y categoría ocupacional [1]–[4].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Nombre***", ""],
              ["[2]", "**Orden**", "El lugar que ocupa en la lista"],
              ["[3]", "**Área***", ""],
              ["[4]", "**Categoría ocupacional***", "Cuadro, Técnico, Administrativo, Servicio u Operario"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-10_nuevo_cargo_2_ac0522c9.jpg",
            alt: "Formulario Nuevo cargo parte 2: preparación y grupo salarial",
            caption: "Parte 2: nivel de preparación, profesión y grupo salarial [5]–[7].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[5]", "**Nivel de Preparación**", "Uno o varios"],
              ["[6]", "**Profesión u oficio requerido**", "Lo que pide el cargo"],
              ["[7]", "**Grupo salarial***", "Fija el salario"],
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-11_nuevo_cargo_3_0eb478b6.jpg",
                alt: "Formulario Nuevo cargo parte 3: condiciones anormales y casillas especiales",
                caption: "Parte 3: CLA [8], Cuadro [9], Especialista Principal [10] y Crear cargo [11].",
              },
              {
                src: "/assets/aistudio/15-12_nuevo_cargo_cla_7bd3cc39.jpg",
                alt: "Opciones de Condiciones Laborales Anormales en Nuevo cargo",
                caption: "Al activar CLA [1] puede elegir pago diurno, nocturno o ambos.",
              },
            ],
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[8]", "**Condiciones anormales (CLA)**", "Al marcarlo puede elegir pago diurno, nocturno o ambos [1]"],
              ["[9]", "**Cuadro**", "Si lo marca, no se genera contrato"],
              ["[10]", "**Especialista Principal**", "Si lo marca, se usa una Resolución en lugar de contrato"],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Crear cargo** [11]."],
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: [
              "Confundir la categoría «Cuadro» [4] con la casilla «Cuadro» [9]. La categoría solo clasifica. La casilla evita que se genere el contrato.",
            ],
          },
        ],
      },
      {
        id: "15.4",
        numberLabel: "15.4",
        title: "Puestos, plazas y horarios",
        where: "Ajustes > Configuración de plantilla > Puestos",
        purpose: "Crear puestos con su número de plazas, jornada laboral y tramos de horario.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/15-13_puestos_e2eba038.jpg",
            alt: "Pestaña Puestos en Configuración de plantilla",
            caption: "Pestaña Puestos [1] y botón + Nuevo puesto [2].",
          },
          {
            type: "paragraph",
            text: "En la pestaña **Puestos** [1], pulse **+ Nuevo puesto** [2]:",
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-14_nuevo_puesto_1_539cf778.jpg",
            alt: "Formulario Nuevo puesto parte 1: cargo, nombre y plazas",
            caption: "Parte 1: cargo, nombre del puesto y número de plazas [1]–[3].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[1]", "**Cargo***", "De él vienen el área y el grupo salarial"],
              ["[2]", "**Nombre del puesto***", ""],
              ["[3]", "**No. de puestos***", "Cuántas personas caben a la vez"],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-15_nuevo_puesto_2_1608031e.jpg",
            alt: "Formulario Nuevo puesto parte 2: lugar, horas y descanso",
            caption: "Parte 2: lugar de trabajo, horas diarias/semanales/mensuales y descanso [4]–[6].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[4]", "**Lugar de trabajo***", ""],
              ["[5]", "**Horas diarias, semanales y mensuales***", "Ejemplo: 8, 44 y 190.6. Escriba las tres"],
              ["[6]", "**Descanso (minutos)***", ""],
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/15-16_nuevo_puesto_3_149dcf95.jpg",
            alt: "Formulario Nuevo puesto parte 3: horario por días y botón Crear puesto",
            caption: "Parte 3: días [7], Desde y Hasta [8], + Añadir horario [9] y Crear puesto [10].",
          },
          {
            type: "table",
            headers: ["N.º", "Campo", "Qué poner"],
            rows: [
              ["[7]", "**Días**", "Pulse los días que comparten horario"],
              ["[8]", "**Desde** y **Hasta**", ""],
              ["[9]", "**+ Añadir horario**", "Púlselo después de cada tramo"],
            ],
          },
          {
            type: "steps",
            items: ["Pulse **Crear puesto** [10]."],
          },
          {
            type: "paragraph",
            text: "**Ejemplo:** marque de lunes a viernes, ponga 08:00 a 16:30 y añada. Después marque sábado, ponga 08:00 a 12:30 y añada otra vez.",
          },
          {
            type: "paragraph",
            text: "**Turnos de noche:** si la hora final es menor que la inicial, como 20:00 a 04:00, la app entiende que termina al día siguiente.",
          },
          {
            type: "callout",
            variant: "error",
            title: "Errores frecuentes",
            items: [
              "«Sin configurar»: eligió días y horas, pero no pulsó **Añadir horario**. Sin horario no se acumulan vacaciones.",
              "Crear tres puestos iguales para tres personas. Cree uno con 3 plazas.",
            ],
          },
          {
            type: "paragraph",
            text: "**Para ampliar plazas,** edite el puesto con el lápiz y cambie el número.",
          },
        ],
      },
      {
        id: "15.5",
        numberLabel: "15.5",
        title: "Funciones de cada puesto",
        where: "Ajustes > Funciones / contenido de trabajo",
        purpose: "Definir los perfiles de funciones necesarios antes de contratar o vincular en cada puesto.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-17_funciones_743e6246.jpg",
                alt: "Listado de Funciones / contenido de trabajo",
                caption: "+ Nueva función [1] y contador Puestos con funciones [2].",
              },
              {
                src: "/assets/aistudio/15-18_nueva_funcion_055bcd38.jpg",
                alt: "Ventana Nueva función por puesto",
                caption: "Puesto* [1], Nombre* [2], tareas y responsabilidades [3] y Crear funciones [4].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Nueva función** [1].",
              "Elija el **Puesto*** [1] y revise el **Nombre*** [2].",
              "Escriba las tareas y responsabilidades [3] y pulse **Crear funciones** [4].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["«Puestos con funciones» [2] está completo. «1 / 3» quiere decir que faltan dos."],
          },
          {
            type: "paragraph",
            text: "Un puesto puede tener varios perfiles. Al contratar se elige uno.",
          },
        ],
      },
      {
        id: "15.6",
        numberLabel: "15.6",
        title: "Datos contractuales y quién firma",
        where: "Ajustes > Datos contractuales",
        purpose: "Configurar el logotipo, organismo, dirección, Año de la Revolución y los representantes legales.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-19_datos_contractuales_9dfb6601.jpg",
                alt: "Formulario Datos contractuales de la entidad",
                caption: "Logotipo [1], organismo y rama [2], código laboral [3], dirección [4], provincia y municipio [5] y Año de la Revolución [6].",
              },
              {
                src: "/assets/aistudio/15-20_representantes_b78eb437.jpg",
                alt: "Sección de representantes en Datos contractuales",
                caption: "Guardar datos contractuales [1], + Agregar cargo de representación [2] y Cambiar representante [3].",
              },
            ],
          },
          {
            type: "subheading",
            text: "Datos de la entidad",
          },
          {
            type: "steps",
            items: [
              "Suba el logotipo [1] en PNG, JPG o WebP, hasta 5 MB.",
              "Complete organismo y rama [2], código laboral [3], dirección [4], provincia y municipio [5] y **Año de la Revolución** [6].",
              "Pulse **Guardar datos contractuales** [1].",
            ],
          },
          {
            type: "callout",
            variant: "warning",
            title: "Actualice el Año de la Revolución cada enero",
            items: ["La app no lo cambia sola y se imprime en los contratos."],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-21_nuevo_representante_90bca1aa.jpg",
                alt: "Ventana Agregar cargo de representación",
                caption: "Cargo [1], nombre [2], fecha desde [3] y Crear cargo [4].",
              },
              {
                src: "/assets/aistudio/15-22_cambiar_representante_4499a011.jpg",
                alt: "Ventana Cambiar representante",
                caption: "Nuevo representante* [1], Fecha efectiva* [2] y Confirmar cambio [3].",
              },
            ],
          },
          {
            type: "subheading",
            text: "Añadir quien firma",
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Agregar cargo de representación** [2]. Puede haber dos activos.",
              "Escriba el cargo [1], el nombre [2] y la fecha desde la que lo ocupa [3]. Pulse **Crear cargo** [4].",
            ],
          },
          {
            type: "subheading",
            text: "Cuando cambia la persona",
          },
          {
            type: "steps",
            items: [
              "Pulse **Cambiar representante** [3].",
              "Escriba el **Nuevo representante*** [1] y la **Fecha efectiva*** [2]. Admite fechas pasadas y futuras.",
              "Pulse **Confirmar cambio** [3].",
            ],
          },
          {
            type: "paragraph",
            text: "Los contratos ya formalizados conservan los datos anteriores.",
          },
        ],
      },
      {
        id: "15.7",
        numberLabel: "15.7",
        title: "Antigüedad y categoría académica",
        where: "Ajustes > Escala de pago de antigüedad",
        purpose: "Definir los tramos mensuales por años o meses de antigüedad y los importes por Máster o Doctor.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-23_antiguedad_09bc2779.jpg",
                alt: "Pantalla Escala de pago de antigüedad y categoría académica",
                caption: "+ Nuevo tramo [1], lista de tramos [2], importes de Máster y Doctor [3] y Guardar [4].",
              },
              {
                src: "/assets/aistudio/15-24_nuevo_tramo_54f3a9e8.jpg",
                alt: "Ventana Nuevo tramo de antigüedad",
                caption: "Desde [1], Hasta [2], Sin límite [3], Total a pagar* [4] y Crear tramo [5].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Revise los tramos [2]. Para añadir otro, pulse **+ Nuevo tramo** [1].",
              "Ponga **Desde** [1] y **Hasta** [2]. Compruebe si está en meses o en años.",
              "Escriba el **Total a pagar*** [4] y pulse **Crear tramo** [5].",
              "Marque **Sin límite** [3] solo en el último.",
              "Para los títulos, escriba los importes de **Máster** y **Doctor** [3] y pulse **Guardar** [4].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["Cada tramo empieza donde termina el anterior."],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Tenga en cuenta",
            items: [
              "Dejar vacío Máster o Doctor significa «No configurado». Un 0 significa que no se paga. Quien tiene los dos títulos cobra solo el de Doctor.",
            ],
          },
        ],
      },
      {
        id: "15.8",
        numberLabel: "15.8",
        title: "Calendario de feriados",
        where: "Ajustes > Calendario anual",
        purpose: "Cargar los feriados nacionales del año y añadir festivos locales antes de abrir prenóminas.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-25_calendario_anual_c75e2716.jpg",
                alt: "Pantalla Calendario anual de feriados",
                caption: "Selector de año [1], Precargar feriados nacionales [2] y + Añadir feriado [3].",
              },
              {
                src: "/assets/aistudio/15-26_anadir_feriado_ee5c798c.jpg",
                alt: "Ventana Añadir feriado",
                caption: "Fecha [1], nombre del feriado [2] y botón de confirmación [3].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Elija el año [1].",
              "Pulse **Precargar feriados nacionales** [2] y revise la lista.",
              "Si falta alguno, pulse **+ Añadir feriado** [3]. Ponga la fecha [1] y el nombre [2], y confirme [3].",
            ],
          },
          {
            type: "callout",
            variant: "warning",
            title: "Hágalo cada año, antes de la primera prenómina",
            items: [
              "Los feriados se descuentan de los días laborables. Al añadir uno se recalculan los borradores de ese mes.",
            ],
          },
        ],
      },
      {
        id: "15.9",
        numberLabel: "15.9",
        title: "Plantillas documentales",
        where: "Ajustes > Plantillas documentales",
        purpose: "Configurar las plantillas Word y Excel con variables para que SiteCorp genere los documentos automáticamente.",
        blocks: [
          {
            type: "paragraph",
            text: "Tipos: contrato determinado, contrato indeterminado, anexo, SC-4-04 de vacaciones, SC-4-04 de certificados, resolución y movimiento de nómina. Todos son de Word, salvo el movimiento de nómina, que es de Excel.",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-27_plantillas_documentales_5555ea1a.jpg",
                alt: "Listado de Plantillas documentales",
                caption: "+ Nueva plantilla [1], etiqueta Activa [2] y botón Abrir [3].",
              },
              {
                src: "/assets/aistudio/15-28_nueva_plantilla_8032b13e.jpg",
                alt: "Ventana Nueva plantilla documental",
                caption: "Tipo* [1], Nombre* [2], descripción [3], vigencia [4], documento original* [5] y Crear plantilla [6].",
              },
            ],
          },
          {
            type: "subheading",
            text: "1. Suba el modelo",
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Nueva plantilla** [1].",
              "Elija el **Tipo*** [1] y escriba el **Nombre*** [2] y la descripción [3].",
              "Ponga la fecha de vigencia [4]. Vacía, se toma la del día en que la active.",
              "Suba el **documento original*** [5], de hasta 10 MB, y pulse **Crear plantilla** [6].",
            ],
          },
          {
            type: "subheading",
            text: "2. Ponga los marcadores en Word",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-29_plantilla_instrucciones_53b2dcbf.jpg",
                alt: "Instrucciones dentro del detalle de una plantilla documental",
                caption: "Guía resumida dentro de la ficha de plantilla [1].",
              },
              {
                src: "/assets/aistudio/15-30_plantilla_archivos_f2d21ae3.jpg",
                alt: "Archivos de versión y panel Versiones",
                caption: "Descargar original [1], Documento configurado [2], Analizar [3] y panel Versiones [4].",
              },
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-31_plantilla_validacion_093dc7ed.jpg",
                alt: "Validación de plantilla lista para activar",
                caption: "Mensaje «Plantilla lista para activar» [1] y conteo de variables [2].",
              },
              {
                src: "/assets/aistudio/15-32_plantilla_variables_8103053f.jpg",
                alt: "Catálogo de variables de la plantilla",
                caption: "Variable disponible [1], botón Copiar [2] y contador de apariciones [3].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Pulse **Abrir** [3] y descargue el original [1].",
              "Busque la variable que necesita [1] y pulse **Copiar** [2].",
              "Péguela en Word en lugar del dato. Donde decía «Juan Pérez García» quedará `{{c.nom}}`.",
              "Guarde el archivo como **.docx**.",
            ],
          },
          {
            type: "subheading",
            text: "3. Revise y active",
          },
          {
            type: "steps",
            items: [
              "Suba el archivo como **Documento configurado** [2] y analícelo [3].",
              "Compruebe que dice «Plantilla lista para activar» [1], con **0** desconocidas y **0** incompatibles [2].",
              "Active la versión en el panel **Versiones** [4].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "La plantilla muestra «Activa» [2]. En el catálogo, «1 aparición» [3] indica que la variable está en su documento.",
            ],
          },
          {
            type: "callout",
            variant: "error",
            title: "Errores frecuentes",
            items: [
              "No deja activar: el archivo está en `.doc`. Guárdelo como `.docx`.",
              "Variable desconocida: está mal escrita. Cópiela del catálogo.",
              "La plantilla activa no se edita: pulse **Nueva versión**.",
            ],
          },
        ],
      },
      {
        id: "15.10",
        numberLabel: "15.10",
        title: "Cargar trabajadores desde Excel",
        where: "Ajustes > Carga inicial de trabajadores",
        purpose: "Migrar de forma masiva a los trabajadores actuales de la entidad usando la plantilla Excel.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/15-35_carga_inicial_95d16ff8.jpg",
            alt: "Pantalla Carga inicial de trabajadores",
            caption: "Descargar plantilla Excel [1], Archivo Excel [2], Validar [3] e Iniciar migración [4].",
          },
          {
            type: "steps",
            items: [
              "Pulse **Descargar plantilla Excel** [1] y rellénela sin cambiar las columnas.",
              "Selecciónela en **Archivo Excel** [2], en `.xlsx` y de hasta 10 MB.",
              "Pulse **Validar** [3]. Revisa el archivo y no crea a nadie.",
              "Corrija los errores en el Excel y valide de nuevo.",
              "Pulse **Iniciar migración** [4].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: ["El lote aparece en **Historial de lotes**. Después vincule a cada persona con su puesto (4.4)."],
          },
        ],
      },
      {
        id: "15.11",
        numberLabel: "15.11",
        title: "Documentos rectores",
        where: "Ajustes > Documentos rectores",
        purpose: "Guardar documentos normativos de la entidad, como el reglamento interno.",
        blocks: [
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/15-33_documentos_rectores_5c6fe893.jpg",
                alt: "Listado de Documentos rectores de la entidad",
                caption: "Listado con el botón + Nuevo documento [1].",
              },
              {
                src: "/assets/aistudio/15-34_nuevo_documento_rector_e79d2c29.jpg",
                alt: "Ventana Nuevo documento rector",
                caption: "Nombre* [1], Documento* [2] y Guardar [3].",
              },
            ],
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Nuevo documento** [1].",
              "Escriba el **Nombre*** [1] y seleccione el **Documento*** [2]. Admite PDF, Word, Excel e imágenes de hasta 10 MB.",
              "Pulse **Guardar** [3].",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 16,
    id: "cap-16",
    title: "Usuarios y permisos",
    summary: "Creación de roles personalizados y asignación o invitación de usuarios con su alcance.",
    introBlocks: [
      {
        type: "paragraph",
        text: "El **rol** dice qué puede hacer una persona. El **alcance** dice en qué entidades.",
      },
    ],
    guides: [
      {
        id: "16.1",
        numberLabel: "16.1",
        title: "Crear un rol",
        where: "Ajustes > Roles y permisos",
        purpose: "Definir perfiles con permisos concretos de consulta o gestión.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/16-01_roles_ebda7c39.jpg",
            alt: "Pantalla Roles y permisos de la entidad",
            caption: "+ Nuevo rol [1], rol Administrador [2], Ver permisos [3], Editar [4], Desactivar [5] y Eliminar [6].",
          },
          {
            type: "paragraph",
            text: "El rol **Administrador** [2] ya existe, tiene todos los permisos y no se edita. Cree otro para quien necesite menos.",
          },
          {
            type: "steps",
            items: [
              "Pulse **+ Nuevo rol** [1].",
              "Escriba el nombre [1] y deje el estado en **Activo** [2].",
              "Marque los permisos [3] a lo largo de la lista. **Gestionar** [4] permite modificar y **Ver** [5] permite consultar.",
              "Pulse **Crear rol** [6].",
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/16-02_nuevo_rol_1_1c894c06.jpg",
                alt: "Formulario Nuevo rol parte 1: nombre, estado y primeros permisos",
                caption: "Nombre [1], estado Activo [2] y bloque de permisos [3].",
              },
              {
                src: "/assets/aistudio/16-03_nuevo_rol_2_f0059ad3.jpg",
                alt: "Formulario Nuevo rol parte 2: permisos Gestionar y Ver",
                caption: "Permisos de modificación (Gestionar [4]) y consulta (Ver [5]).",
              },
            ],
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/16-04_nuevo_rol_3_cfabf957.jpg",
                alt: "Formulario Nuevo rol parte 3: continuación de permisos",
                caption: "Bloque intermedio de permisos por módulo.",
              },
              {
                src: "/assets/aistudio/16-05_nuevo_rol_4_68fb29e0.jpg",
                alt: "Formulario Nuevo rol parte 4: últimos permisos",
                caption: "Últimos apartados de la matriz de permisos.",
              },
            ],
          },
          {
            type: "screenshot",
            src: "/assets/aistudio/16-06_nuevo_rol_5_fa0ce75b.jpg",
            alt: "Formulario Nuevo rol parte 5: botón Crear rol",
            caption: "Botón Crear rol [6] al final del formulario.",
          },
          {
            type: "table",
            title: "Ejemplos de roles",
            headers: ["Rol", "Permisos que marcaría"],
            rows: [
              [
                "**Recursos humanos**",
                "Gestionar y ver: candidatos, trabajadores, contratación, contratos, anexos, documentos de trabajadores, vacaciones y certificados. Ver alertas de contratos",
              ],
              [
                "**Nómina**",
                "Gestionar y ver prenómina. Ver: trabajadores, vacaciones, certificados, compensación y escala de antigüedad",
              ],
              [
                "**Seguridad**",
                "Gestionar y ver seguridad y salud en el trabajo. Ver trabajadores",
              ],
              [
                "**Consulta**",
                "Solo los permisos «Ver» que necesite",
              ],
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Marque siempre «Ver» junto a «Gestionar» en el mismo apartado",
            items: [
              "En SiteCorp los permisos «Gestionar» y «Ver» se comprueban por separado en varias pantallas y listados. Marcar ambos garantiza acceso completo al módulo.",
            ],
          },
          {
            type: "paragraph",
            text: "En cada rol puede **Ver permisos** [3], **Editar** [4], **Desactivar** [5] o **Eliminar** [6].",
          },
          {
            type: "callout",
            variant: "error",
            title: "Error frecuente",
            items: ["Un rol con «0 permisos» no deja hacer nada. Edítelo y marque los que falten."],
          },
        ],
      },
      {
        id: "16.2",
        numberLabel: "16.2",
        title: "Dar acceso a una persona",
        where: "Ajustes > Usuarios > Gestionar acceso e invitar",
        purpose: "Asignar rol a un usuario existente o enviar una invitación por correo electrónico.",
        blocks: [
          {
            type: "screenshot",
            src: "/assets/aistudio/16-07_usuarios_9f266668.jpg",
            alt: "Pantalla Usuarios de la entidad",
            caption: "Botón Gestionar acceso e invitar [1].",
          },
          {
            type: "screenshot_pair",
            screenshots: [
              {
                src: "/assets/aistudio/16-08_asignar_usuario_b5e25174.jpg",
                alt: "Ventana Gestionar acceso: asignar usuario existente",
                caption: "Acceso directo [1], selector de usuario [2], rol [3], alcance [4] y Asignar acceso [5].",
              },
              {
                src: "/assets/aistudio/16-09_invitar_usuario_9c37e3c4.jpg",
                alt: "Ventana Gestionar acceso: invitar usuario por correo",
                caption: "Correo a invitar [6], rol [7], alcance [8] y Registrar invitación [9].",
              },
            ],
          },
          {
            type: "subheading",
            text: "Si ya tiene usuario en SiteCorp",
          },
          {
            type: "steps",
            items: [
              "Elija el usuario [2], el rol [3] y el alcance [4].",
              "Pulse **Asignar acceso** [5].",
            ],
          },
          {
            type: "subheading",
            text: "Si es nueva",
          },
          {
            type: "steps",
            items: [
              "Baje hasta **Invitar a esta entidad** y escriba su correo [6].",
              "Elija el rol [7] y el alcance [8].",
              "Pulse **Registrar invitación** [9].",
            ],
          },
          {
            type: "callout",
            variant: "check",
            title: "Compruebe",
            items: [
              "La persona aparece en **Acceso directo** [1]. Si fue invitada, el acceso se activa cuando acepta.",
            ],
          },
          {
            type: "callout",
            variant: "tip",
            title: "Alcance",
            items: [
              "«Solo esta entidad» limita el acceso a la entidad actual. Si su entidad tiene otras por debajo, puede incluirlas. **Acceso heredado** muestra a quienes entran por una entidad superior.",
            ],
          },
        ],
      },
    ],
  },
  {
    number: 17,
    id: "cap-17",
    title: "Rutinas recomendadas",
    summary: "Lista interactiva de comprobaciones diarias, semanales, mensuales y anuales.",
    guides: [
      {
        id: "17",
        numberLabel: "17",
        title: "Rutinas recomendadas",
        purpose: "Mantener al día avisos, contratos, prenóminas, calendario anual y capacitaciones.",
        blocks: [
          {
            type: "paragraph",
            text: "Marque cada tarea conforme la complete. Sus marcas se guardan automáticamente en este navegador.",
          },
          {
            type: "checklist",
            groups: [
              {
                id: "daily",
                title: "Cada día",
                items: [
                  { id: "d-1", text: "Atender los avisos de Resumen" },
                  { id: "d-2", text: "Generar los documentos pendientes" },
                ],
              },
              {
                id: "weekly",
                title: "Cada semana",
                items: [
                  { id: "w-1", text: "Revisar los vencimientos de contratos" },
                  { id: "w-2", text: "Formalizar los anexos pendientes" },
                  { id: "w-3", text: "Revisar las medidas de SST vencidas y los EPP por reponer" },
                ],
              },
              {
                id: "monthly",
                title: "Cada mes, antes de la prenómina",
                items: [
                  { id: "m-1", text: "Registrar los certificados y las vacaciones del mes" },
                  { id: "m-2", text: "Comprobar que no queda nadie en Pendientes de vinculación" },
                  { id: "m-3", text: "Revisar los feriados" },
                  { id: "m-4", text: "Revisar, exportar y cerrar la prenómina" },
                ],
              },
              {
                id: "annual",
                title: "Cada enero",
                items: [
                  { id: "a-1", text: "Cargar los feriados del año" },
                  { id: "a-2", text: "Actualizar el Año de la Revolución" },
                  { id: "a-3", text: "Programar las capacitaciones del año" },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  {
    number: 18,
    id: "cap-18",
    title: "Problemas habituales",
    summary: "Soluciones directas a las dudas y bloqueos más frecuentes en la operación diaria.",
    guides: [
      {
        id: "18",
        numberLabel: "18",
        title: "Problemas habituales",
        purpose: "Localizar la causa probable y la guía exacta para resolver cada incidencia.",
        blocks: [
          {
            type: "table",
            headers: ["Qué ocurre", "Causa probable", "Solución"],
            rows: [
              ["No encuentro a un trabajador", "Hay un filtro activo o fue dado de baja", "Quite los filtros y mire en Reingresos (7.2)"],
              ["El botón de confirmar está apagado", "Falta un dato obligatorio", "Lea «Datos pendientes» en el formulario"],
              ["No aparece el representante", "No hay fecha de firma, o nadie estaba vigente ese día", "Ponga la fecha y revise 15.6"],
              ["Un puesto no sale para contratar", "No tiene plazas libres o está inactivo", "Amplíe plazas (15.4)"],
              ["Una persona no acumula vacaciones", "No tiene puesto con horario", "4.4 o 15.4"],
              ["No aparece en la prenómina", "No está vinculada a un puesto", "4.4 y después **Actualizar trabajadores**"],
              ["El salario firmado no coincide con la escala", "Hay un anexo sin formalizar", "6.3"],
              ["«Falta plantilla» al generar", "No hay plantilla activa de ese tipo", "15.9"],
              ["No hay participantes para marcar", "El filtro de área está en un área vacía", "Cambie el área"],
              ["No veo un módulo", "Su rol no lo permite o la entidad no lo tiene", "Hable con el administrador"],
            ],
          },
        ],
      },
    ],
  },
  {
    number: 19,
    id: "cap-19",
    title: "Glosario",
    summary: "Definición breve de los 18 términos laborales y del sistema usados en SiteCorp.",
    guides: [
      {
        id: "19",
        numberLabel: "19",
        title: "Glosario",
        purpose: "Consultar el significado de las siglas y conceptos propios de la operación en SiteCorp.",
        blocks: [
          {
            type: "table",
            headers: ["Término", "Significado"],
            rows: [
              ["**Alta / Baja**", "Inicio y fin de un período laboral"],
              ["**Anexo**", "Documento que modifica un contrato sin sustituirlo"],
              ["**Anexo 14B**", "Modelo oficial de la plantilla de personal"],
              ["**Cargo**", "Qué se hace y cuánto se paga"],
              ["**CLA**", "Condiciones laborales anormales"],
              ["**Devengo**", "Días de vacaciones que se acumulan cada mes"],
              ["**EPP**", "Equipo de protección personal"],
              ["**Formalizar**", "Registrar la firma y dejar el cambio en firme"],
              ["**Grupo escala**", "Nivel salarial del cargo"],
              ["**Pluriempleo**", "Segundo contrato de la misma persona en otro puesto"],
              ["**Prenómina**", "Cálculo mensual previo a la nómina"],
              ["**Procedencia**", "De dónde viene el trabajador al ser alta"],
              ["**PTS**", "Procedimiento de trabajo seguro"],
              ["**Puesto**", "Dónde, en qué horario y cuántas plazas"],
              ["**Reingreso**", "Vuelta de una persona dada de baja"],
              ["**SC-4-04**", "Modelo oficial para vacaciones y certificados médicos"],
              ["**SST**", "Seguridad y salud en el trabajo"],
              ["**Vincular**", "Asignar un puesto a una persona que ya está en la app"],
            ],
          },
        ],
      },
    ],
  },
]
