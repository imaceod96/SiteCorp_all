/**
 * Dominio del Manual de Gestor de SiteCorp (v2.5.0).
 *
 * Contiene la guía paso a paso en 4 fases y 16 pasos para configurar un cliente
 * nuevo desde el alta hasta la primera contratación, los requisitos previos,
 * la lista de cierre y la referencia de pantallas de consulta y operación.
 */

export type SetupPhaseId = "A" | "B" | "C" | "D"

export interface SetupPhase {
  id: SetupPhaseId
  code: string
  title: string
  subtitle: string
  stepRange: string
}

export interface SetupScreenshotMarker {
  number: string
  label: string
}

export interface SetupScreenshot {
  code: string
  title: string
  imagePath: string
  caption: string
  markers: SetupScreenshotMarker[]
}

export interface SetupProcedureBlock {
  title?: string
  items: string[]
  note?: string
}

export interface SetupGuideStep {
  stepNumber: number
  id: string
  phaseId: SetupPhaseId
  phaseTitle: string
  title: string
  shortTitle: string
  where: string
  route: string
  needsBefore: string
  purpose: string
  scope: "global" | "entity"
  screenshots: SetupScreenshot[]
  procedures: SetupProcedureBlock[]
  checkResult: string[]
  keepInMind: string[]
}

export interface ClosingChecklistItem {
  id: string
  phaseId: SetupPhaseId
  label: string
  detail: string
  stepRef: number
}

export interface ManualSection {
  id: string
  title: string
  category: "global" | "operativa" | "sst_bienestar"
  subtitle: string
  route?: string
  realImagePath?: string
  rolesAllowed: string[]
  permissionsRequired: string[]
  purpose: string
  description: string
  keyElements: {
    name: string
    description: string
  }[]
  workflows: {
    title: string
    steps: string[]
  }[]
  businessRules: string[]
  mockup: {
    headerTitle: string
    headerSubtitle: string
    badges: string[]
    kpis?: { label: string; value: string; trend?: string; color?: "default" | "success" | "warning" | "danger" }[]
    tabs?: string[]
    tableColumns?: string[]
    tableRows?: { [key: string]: string }[]
    actionButtons?: string[]
    notes?: string
  }
}

export const MANUAL_METADATA = {
  platformName: "SiteCorp",
  moduleName: "Manual de Gestor",
  title: "Configuración inicial de un cliente en SiteCorp",
  subtitle: "Guía para el gestor, del alta del cliente a la primera contratación.",
  version: "2.5.0",
  editionDate: "Diciembre 2026",
  code: "MAN-SITECORP-GESTOR-2.5.0",
  author: "Equipo de Documentación Operativa SiteCorp",
  audience: "Gestores de Plataforma, Administradores de Entidad y Especialistas de Recursos Humanos",
  howToReadScreenshots:
    "Los números rojos de cada captura ([1], [2]…) corresponden a los números entre corchetes del texto. En las capturas 10 y 11, los números rojos indican el número de paso dentro de Ajustes. Los campos marcados con * son obligatorios en la aplicación.",
  repeatRule:
    "Repita los pasos 3 a 16 en cada entidad que tenga Cuenta SiteCorp. El plan, los roles y, en régimen Empresarial, la escala salarial son propios de cada entidad.",
  summary:
    "Guía práctica en 4 fases y 16 pasos para dejar operativo a un cliente nuevo de principio a fin, acompañada de lista de cierre y referencia de pantallas de operación diaria.",
}

export const BEFORE_YOU_START_ITEMS: string[] = [
  "Nombre del cliente y organigrama: grupo empresarial, empresas y UEB. Si es por cuenta propia: TCP, MIPYME o PYME.",
  "Régimen de cada entidad: Presupuestada o Empresarial.",
  "Qué paquetes contrató cada entidad con Cuenta SiteCorp: Básico (siempre incluido), Prenómina, y Capacitación y SST.",
  "Grupos salariales con importe mensual en CUP y fecha de vigencia (solo en entidades de régimen Empresarial; las Presupuestadas aplican la escala global de SiteCorp).",
  "Lista de áreas, cargos y puestos, con cantidad de plazas autorizadas, lugar de trabajo, jornada y horario habitual.",
  "Funciones o contenido de trabajo de cada puesto.",
  "Organismo al que pertenece, rama, código laboral/organizacional, dirección, provincia, municipio, Año de la Revolución y logotipo de la entidad.",
  "Nombre completo, cargo y fecha de inicio de quienes firman contratos en la entidad (máximo 2 cargos activos).",
  "Tramos continuos de pago por antigüedad e importes mensuales por Máster y Doctor.",
  "Días feriados del año (nacionales o propios de la entidad) para el calendario anual.",
  "Modelos oficiales de contratos, anexos, SC-4-04, resoluciones y movimiento de nómina en Word (.doc o .docx) y Excel (.xlsx).",
  "Personas que usarán la aplicación (correo y qué debe poder hacer cada una) y lista de trabajadores actuales para la carga inicial.",
]

export const SETUP_PHASES: SetupPhase[] = [
  {
    id: "A",
    code: "Fase A",
    title: "Alta del cliente",
    subtitle: "Pasos 1 a 4 · Creación del cliente, entidades, plan inicial y acceso a la entidad.",
    stepRange: "Pasos 1–4",
  },
  {
    id: "B",
    code: "Fase B",
    title: "Estructura de la entidad",
    subtitle: "Pasos 5 a 9 · Escala salarial, áreas, cargos, puestos y funciones.",
    stepRange: "Pasos 5–9",
  },
  {
    id: "C",
    code: "Fase C",
    title: "Contratos y pagos",
    subtitle: "Pasos 10 a 13 · Datos contractuales, representantes, antigüedad, calendario y plantillas.",
    stepRange: "Pasos 10–13",
  },
  {
    id: "D",
    code: "Fase D",
    title: "Personas y cierre",
    subtitle: "Pasos 14 a 16 · Roles, usuarios, trabajadores actuales y comprobación final en Contratación.",
    stepRange: "Pasos 14–16",
  },
]

export const SETUP_GUIDE_STEPS: SetupGuideStep[] = [
  // =========================================================================
  // FASE A: ALTA DEL CLIENTE (1–4)
  // =========================================================================
  {
    stepNumber: 1,
    id: "paso-1",
    phaseId: "A",
    phaseTitle: "Fase A. Alta del cliente",
    title: "Crear el cliente",
    shortTitle: "1. Crear el cliente",
    where: "Administración Global > Clientes",
    route: "/admin/organizations",
    needsBefore: "Nombre y tipo de cliente (organización general o Cuenta propia)",
    purpose: "Crear el contenedor que agrupa todas las entidades de un mismo cliente.",
    scope: "global",
    screenshots: [
      {
        code: "01_clientes_arbol",
        title: "Clientes y Árbol organizativo",
        imagePath: "/assets/aistudio/01_clientes_arbol_ff01b26e.jpg",
        caption: "Pantalla principal de Clientes en Administración Global con botón + Crear cliente y acciones del árbol.",
        markers: [
          { number: "1", label: "Botón + Crear cliente" },
          { number: "2", label: "Botón + Grupo en un cliente" },
          { number: "3", label: "Botón + Empresa en un grupo" },
          { number: "4", label: "Botón + UEB en una empresa" },
          { number: "5", label: "Botón Gestionar para entrar a la entidad" },
        ],
      },
      {
        code: "02_crear_cliente",
        title: "Formulario Crear cliente",
        imagePath: "/assets/aistudio/02_crear_cliente_64ab6a5e.jpg",
        caption: "Campos de alta del cliente y selector Cuenta propia para TCP, MIPYME o PYME.",
        markers: [
          { number: "1", label: "Campo Nombre" },
          { number: "2", label: "Campo Descripción" },
          { number: "3", label: "Casilla Cliente activo" },
          { number: "4", label: "Casilla Cuenta propia" },
          { number: "5", label: "Botón Crear cliente" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "En el menú lateral de Administración Global, pulse Clientes.",
          "Escriba el nombre en el buscador para confirmar que el cliente no existe ya.",
          "Pulse + Crear cliente (captura 01 [1]).",
          "Complete el formulario (captura 02): [1] Nombre (ejemplo: Grupo Empresarial Mayabeque), [2] Descripción (opcional), [3] Cliente activo (déjelo marcado) y [4] Cuenta propia (márquelo solo si el cliente es TCP, MIPYME o PYME).",
          "Pulse [5] Crear cliente.",
        ],
      },
    ],
    checkResult: [
      "El sistema muestra un aviso confirmando la creación y el cliente aparece en el Árbol organizativo con la etiqueta «Cliente activo».",
    ],
    keepInMind: [
      "El código del cliente se genera automáticamente a partir del nombre y no cambia aunque después lo renombre.",
      "Un cliente por sí solo no gestiona trabajadores: en el Paso 2 debe crear sus entidades dentro de él.",
    ],
  },
  {
    stepNumber: 2,
    id: "paso-2",
    phaseId: "A",
    phaseTitle: "Fase A. Alta del cliente",
    title: "Crear sus entidades",
    shortTitle: "2. Crear sus entidades",
    where: "Administración Global > Clientes",
    route: "/admin/organizations",
    needsBefore: "Paso 1 (cliente creado) y organigrama del cliente",
    purpose: "Dibujar el organigrama del cliente y activar Cuenta SiteCorp en las entidades que usarán la aplicación.",
    scope: "global",
    screenshots: [
      {
        code: "03_nuevo_grupo",
        title: "Nueva entidad: Grupo empresarial",
        imagePath: "/assets/aistudio/03_nuevo_grupo_b1a29dfd.jpg",
        caption: "Formulario para registrar un Grupo empresarial bajo un cliente.",
        markers: [
          { number: "1", label: "Campo Nombre *" },
          { number: "2", label: "Selector Régimen *" },
          { number: "3", label: "Casilla Cuenta SiteCorp" },
          { number: "4", label: "Botón Crear entidad" },
        ],
      },
      {
        code: "04_nueva_empresa",
        title: "Nueva entidad: Empresa",
        imagePath: "/assets/aistudio/04_nueva_empresa_6acd64ae.jpg",
        caption: "Formulario para crear una Empresa dentro de un grupo empresarial.",
        markers: [
          { number: "1", label: "Campo Nombre *" },
          { number: "2", label: "Selector Régimen *" },
          { number: "3", label: "Selector Entidad superior *" },
          { number: "4", label: "Casilla Cuenta SiteCorp" },
          { number: "5", label: "Botón Crear entidad" },
        ],
      },
      {
        code: "05_nueva_entidad_cuenta_propia",
        title: "Nueva entidad en cliente de Cuenta propia",
        imagePath: "/assets/aistudio/05_nueva_entidad_cuenta_propia_9e6d3442.jpg",
        caption: "Alta de entidad TCP, MIPYME o PYME bajo régimen Empresarial fijo.",
        markers: [
          { number: "1", label: "Campo Nombre *" },
          { number: "2", label: "Selector Tipo * (TCP, MIPYME o PYME)" },
          { number: "3", label: "Casilla Cuenta SiteCorp" },
          { number: "4", label: "Botón Crear entidad" },
        ],
      },
    ],
    procedures: [
      {
        title: "Si es un cliente con grupo empresarial, empresas y UEB",
        items: [
          "En la fila del cliente dentro del Árbol organizativo, pulse + Grupo (captura 01 [2]).",
          "En el diálogo + Nueva entidad (captura 03), escriba [1] Nombre *, seleccione [2] Régimen * (Presupuestada o Empresarial) y marque [3] Cuenta SiteCorp solo si ese grupo gestionará plantilla y trabajadores propios dentro de la aplicación.",
          "Pulse [4] Crear entidad.",
          "Para agregar una empresa al grupo, pulse + Empresa (captura 01 [3]), complete [1] Nombre *, [2] Régimen *, verifique [3] Entidad superior *, decida si lleva [4] Cuenta SiteCorp y pulse [5] Crear entidad (captura 04).",
          "Si una empresa tiene UEB, pulse + UEB en su fila (captura 01 [4]). El formulario abre con Tipo * fijado en «UEB / Unidad Empresarial de Base», el Régimen * heredado de la empresa superior y la Entidad superior * preseleccionada; complete el Nombre *, marque Cuenta SiteCorp si corresponde y pulse Crear entidad.",
        ],
      },
      {
        title: "Si es un cliente de Cuenta propia (TCP, MIPYME o PYME)",
        items: [
          "En la fila del cliente pulse + Entidad.",
          "En el formulario (captura 05), rellene [1] Nombre *, elija en [2] Tipo * entre TCP, MIPYME o PYME (el Régimen * queda fijado automáticamente en Empresarial) y marque [3] Cuenta SiteCorp.",
          "Pulse [4] Crear entidad.",
        ],
      },
    ],
    checkResult: [
      "La aplicación muestra el aviso «Entidad creada» y cada nodo aparece ordenado bajo el cliente.",
      "Las entidades marcadas muestran la etiqueta «Cuenta SiteCorp» y un botón naranja «Plan» pendiente de asignar.",
    ],
    keepInMind: [
      "Si una entidad solo figura para completar el organigrama pero no tendrá gestión propia en SiteCorp, déjela sin marcar Cuenta SiteCorp; aparecerá con «Sin gestión SiteCorp».",
      "No se puede entrar a Gestionar ni trabajar en una entidad con Cuenta SiteCorp hasta asignarle su plan en el Paso 3.",
    ],
  },
  {
    stepNumber: 3,
    id: "paso-3",
    phaseId: "A",
    phaseTitle: "Fase A. Alta del cliente",
    title: "Asignar el plan inicial",
    shortTitle: "3. Asignar el plan inicial",
    where: "Administración Global > Gestión > Plan",
    route: "/admin/plans",
    needsBefore: "Paso 2 (entidad creada con Cuenta SiteCorp)",
    purpose: "Habilitar los paquetes contratados por esa entidad para desbloquear su espacio de trabajo.",
    scope: "global",
    screenshots: [
      {
        code: "06_plan_pendiente",
        title: "Acceso directo desde el botón Plan",
        imagePath: "/assets/aistudio/06_plan_pendiente_d10c2ebb.jpg",
        caption: "Una entidad recién creada muestra el botón naranja Plan y la acción Gestionar deshabilitada hasta asignar el plan.",
        markers: [
          { number: "1", label: "Botón naranja Plan en la entidad" },
          { number: "2", label: "Botón Gestionar (se habilita tras asignar el plan)" },
        ],
      },
      {
        code: "07_plan_paquetes",
        title: "Selección de entidad y paquetes funcionales",
        imagePath: "/assets/aistudio/07_plan_paquetes_05144665.jpg",
        caption: "Buscador de cuentas SiteCorp e interruptores para Paquete 1, Paquete 2 y Paquete 3.",
        markers: [
          { number: "1", label: "Buscador de cuenta SiteCorp" },
          { number: "2", label: "Tarjeta de la entidad seleccionada" },
          { number: "3", label: "Interruptor Paquete 2 — Prenómina" },
          { number: "4", label: "Interruptor Paquete 3 — Capacitación y SST" },
        ],
      },
      {
        code: "08_plan_asignar",
        title: "Resumen y botón Asignar plan inicial",
        imagePath: "/assets/aistudio/08_plan_asignar_fa77f5d0.jpg",
        caption: "Combinación resultante e inicio de confirmación del plan inicial.",
        markers: [
          { number: "1", label: "Bloque Combinación resultante" },
          { number: "2", label: "Botón Asignar plan inicial" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "Desde Clientes, pulse el botón naranja Plan de la entidad (captura 06 [1]), o vaya por el menú lateral a Gestión > Plan.",
          "Si entra desde el menú lateral, busque la entidad en [1] y seleccione su tarjeta [2] (captura 07).",
          "Paquete 1 — Básico viene siempre activo. Active [3] Paquete 2 — Prenómina y/o [4] Paquete 3 — Capacitación y SST según lo contratado por el cliente.",
          "Revise en [1] la Combinación resultante y pulse [2] Asignar plan inicial (captura 08).",
          "En el cuadro de confirmación «Confirmar asignación de plan inicial» que se abre en pantalla, puede escribir un Motivo u observación del cambio (opcional) y pulsar Confirmar y aplicar cambios.",
        ],
      },
    ],
    checkResult: [
      "Aparece el aviso «Plan actualizado correctamente», el estado cambia de «Sin plan asignado (pendiente)» a la combinación contratada y en el listado de Clientes se habilita el botón Gestionar.",
    ],
    keepInMind: [
      "Cada entidad con Cuenta SiteCorp tiene su propio plan; habilitar un paquete en una empresa no lo activa automáticamente en otras del mismo grupo.",
      "Si en el futuro retira un paquete y vuelve a activarlo, los datos históricos de la entidad se conservan intactos.",
    ],
  },
  {
    stepNumber: 4,
    id: "paso-4",
    phaseId: "A",
    phaseTitle: "Fase A. Alta del cliente",
    title: "Entrar a la entidad",
    shortTitle: "4. Entrar a la entidad",
    where: "Administración Global > Clientes > Gestionar",
    route: "/home",
    needsBefore: "Paso 3 (plan asignado)",
    purpose: "Entrar al espacio de trabajo propio de la entidad y abrir el mapa de Ajustes.",
    scope: "entity",
    screenshots: [
      {
        code: "09_entidad_resumen",
        title: "Espacio interno de la entidad: Resumen",
        imagePath: "/assets/aistudio/09_entidad_resumen_f15436ba.jpg",
        caption: "Vista inicial al entrar a una entidad mediante Gestionar.",
        markers: [
          { number: "1", label: "Indicador superior de la entidad activa" },
          { number: "2", label: "Menú lateral Ajustes" },
          { number: "3", label: "Enlace Regresar a Administración..." },
        ],
      },
      {
        code: "10_ajustes_mapa_1",
        title: "Mapa de Ajustes (parte superior)",
        imagePath: "/assets/aistudio/10_ajustes_mapa_1_beb36a71.jpg",
        caption: "Los números rojos muestran qué paso corresponde a cada tarjeta de Organización, Personal y Salarios.",
        markers: [
          { number: "6-8", label: "Configuración de plantilla (Áreas, Cargos y Puestos)" },
          { number: "9", label: "Funciones / contenido de trabajo" },
          { number: "15", label: "Carga inicial de trabajadores" },
          { number: "5", label: "Escala salarial" },
          { number: "11", label: "Escala de pago de antigüedad" },
          { number: "12", label: "Calendario anual" },
        ],
      },
      {
        code: "11_ajustes_mapa_2",
        title: "Mapa de Ajustes (parte inferior)",
        imagePath: "/assets/aistudio/11_ajustes_mapa_2_1bb53647.jpg",
        caption: "Continuación del mapa de Ajustes para Contratos, Documentación y Accesos.",
        markers: [
          { number: "5", label: "Escala salarial" },
          { number: "11", label: "Escala de pago de antigüedad" },
          { number: "12", label: "Calendario anual" },
          { number: "10", label: "Datos contractuales" },
          { number: "13", label: "Plantillas documentales" },
          { number: "14", label: "Usuarios y Roles y permisos" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "En Clientes, ubique la entidad y pulse Gestionar (captura 06 [2]).",
          "Verifique arriba a la izquierda [1] que aparece el nombre de la entidad correcta (captura 09).",
          "En el menú lateral, pulse [2] Ajustes para abrir el mapa de configuración de la entidad (capturas 10 y 11).",
        ],
      },
    ],
    checkResult: [
      "El menú lateral muestra los submódulos de la entidad (Resumen, Personas, Contratación, Plantilla, Ajustes y los paquetes contratados) y aparece el botón [3] Regresar a Administración... abajo a la izquierda.",
    ],
    keepInMind: [
      "Si en algún momento necesita cambiar de entidad o volver al nivel global, pulse [3] Regresar a Administración... al final del menú lateral.",
    ],
  },

  // =========================================================================
  // FASE B: ESTRUCTURA DE LA ENTIDAD (5–9)
  // =========================================================================
  {
    stepNumber: 5,
    id: "paso-5",
    phaseId: "B",
    phaseTitle: "Fase B. Estructura de la entidad",
    title: "Escala salarial",
    shortTitle: "5. Escala salarial",
    where: "Entidad > Ajustes > Escala salarial",
    route: "/settings/salary",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Definir los grupos salariales en CUP de la entidad (o verificar la escala global en régimen Presupuestado).",
    scope: "entity",
    screenshots: [
      {
        code: "12_escala_salarial",
        title: "Escala salarial empresarial de la entidad",
        imagePath: "/assets/aistudio/12_escala_salarial_85daa6fb.jpg",
        caption: "Banner de régimen, listado de grupos salariales y acciones de gestión.",
        markers: [
          { number: "1", label: "Banner informativo del régimen (EMPRESARIAL)" },
          { number: "2", label: "Botón + Añadir grupo salarial" },
          { number: "3", label: "Botón Cambiar salario en un grupo" },
          { number: "4", label: "Botón Ver historial" },
        ],
      },
      {
        code: "13_anadir_grupo_salarial",
        title: "Diálogo Añadir grupo salarial",
        imagePath: "/assets/aistudio/13_anadir_grupo_salarial_3607a9a1.jpg",
        caption: "Registro del importe en CUP y fecha de vigencia de un nuevo grupo salarial.",
        markers: [
          { number: "1", label: "Campo Salario * (monto en CUP)" },
          { number: "2", label: "Campo Vigente desde *" },
          { number: "3", label: "Botón Guardar" },
        ],
      },
      {
        code: "14_cambiar_salario",
        title: "Revisar cambio salarial",
        imagePath: "/assets/aistudio/14_cambiar_salario_39b15057.jpg",
        caption: "Actualización de importe conservando historial y preparando anexos si hay trabajadores.",
        markers: [
          { number: "1", label: "Campo Nuevo importe *" },
          { number: "2", label: "Campo Fecha efectiva *" },
          { number: "3", label: "Aviso de impacto en trabajadores" },
          { number: "4", label: "Botón Confirmar cambio salarial" },
        ],
      },
      {
        code: "15_escala_presupuestada_global",
        title: "Escala salarial presupuestada global",
        imagePath: "/assets/aistudio/15_escala_presupuestada_global_9a496ef6.jpg",
        caption: "Vista en Administración Global > Ajustes > Escala salarial presupuestada para entidades Presupuestadas.",
        markers: [
          { number: "1", label: "Opción Escala salarial presupuestada en Ajustes globales" },
          { number: "2", label: "Banner informativo Escala global PRESUPUESTADA" },
          { number: "3", label: "Botón + Añadir grupo salarial global" },
        ],
      },
    ],
    procedures: [
      {
        title: "Si la entidad es de régimen Empresarial",
        items: [
          "Entre a Ajustes > Escala salarial (captura 10 [5]).",
          "Si la entidad aún no tiene escala configurada, verá la tarjeta «Sin escala salarial empresarial» con el botón Configurar escala salarial. Púlselo, escriba el Nombre de la escala (obligatorio), confirme Moneda (CUP) y Vigente desde (opcional: si se deja vacío toma la fecha actual), y pulse Crear escala.",
          "Una vez creada la escala (captura 12), pulse [2] + Añadir grupo salarial para registrar cada grupo en orden creciente (I, II, III…).",
          "En el diálogo Añadir grupo salarial (captura 13), escriba [1] Salario * en CUP (debe ser mayor que 0 y mayor o igual que el grupo anterior), indique [2] Vigente desde * y pulse [3] Guardar.",
          "Si más adelante necesita actualizar el salario de un grupo existente, pulse [3] Cambiar salario en su fila (captura 12), complete Nuevo importe * y Fecha efectiva *, revise el aviso [3] y pulse [4] Confirmar cambio salarial (captura 14).",
        ],
      },
      {
        title: "Si la entidad es de régimen Presupuestado",
        items: [
          "Dentro de la entidad verá en modo solo lectura la Escala salarial presupuestada general de SiteCorp.",
          "Si necesita consultar o ampliar grupos, use el botón Ver escala o hágalo desde Administración Global > Ajustes > Escala salarial presupuestada (captura 15).",
        ],
      },
    ],
    checkResult: [
      "Los grupos salariales aparecen listados con su secuencia (Grupo I, Grupo II…), importe en CUP, etiqueta «Activo» y fecha de vigencia.",
    ],
    keepInMind: [
      "Sin al menos un grupo salarial activo no podrá crear cargos en el Paso 7.",
      "Los grupos se añaden en secuencia numérica ascendente y los cambios salariales futuros conservan el histórico sin borrar importes anteriores.",
    ],
  },
  {
    stepNumber: 6,
    id: "paso-6",
    phaseId: "B",
    phaseTitle: "Fase B. Estructura de la entidad",
    title: "Áreas",
    shortTitle: "6. Áreas",
    where: "Ajustes > Configuración de plantilla > pestaña Áreas",
    route: "/settings/staffing",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Crear las áreas y subáreas organizativas que componen la entidad.",
    scope: "entity",
    screenshots: [
      {
        code: "16_areas",
        title: "Pestaña Áreas en Configuración de plantilla",
        imagePath: "/assets/aistudio/16_areas_e4c043b4.jpg",
        caption: "Listado de áreas organizativas con acciones para añadir subáreas, editar o desactivar.",
        markers: [
          { number: "1", label: "Pestaña Áreas" },
          { number: "2", label: "Botón + Nueva área" },
          { number: "3", label: "Botón Subárea en una fila existente" },
        ],
      },
      {
        code: "17_nueva_area",
        title: "Diálogo Nueva área",
        imagePath: "/assets/aistudio/17_nueva_area_149efef8.jpg",
        caption: "Formulario para crear un área principal o subordinada a un área superior.",
        markers: [
          { number: "1", label: "Campo Nombre *" },
          { number: "2", label: "Campo Orden" },
          { number: "3", label: "Selector Área superior" },
          { number: "4", label: "Botón Crear área" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "Entre a Ajustes > Configuración de plantilla (captura 10 [6-8]) y verifique que está activa la pestaña [1] Áreas (captura 16).",
          "Pulse [2] + Nueva área.",
          "En el formulario (captura 17), complete: [1] Nombre * (ejemplo: Dirección, Recursos Humanos, Operaciones), [2] Orden (número que define la posición en pantallas e informes; menor número = mayor prioridad) y [3] Área superior (déjelo en «Sin área superior (área principal)» si es principal, o pulse Subárea directamente en la fila padre).",
          "Opcionalmente escriba una Descripción y pulse [4] Crear área.",
        ],
      },
    ],
    checkResult: [
      "El modal se cierra y el área nueva aparece inmediatamente en el listado con la etiqueta «Activa» y su número de orden.",
    ],
    keepInMind: [
      "Una subárea no puede tener un orden menor (mayor prioridad visual) que su área superior.",
      "Solo las áreas activas estarán disponibles al crear cargos en el Paso 7.",
    ],
  },
  {
    stepNumber: 7,
    id: "paso-7",
    phaseId: "B",
    phaseTitle: "Fase B. Estructura de la entidad",
    title: "Cargos",
    shortTitle: "7. Cargos",
    where: "Ajustes > Configuración de plantilla > pestaña Cargos",
    route: "/settings/staffing",
    needsBefore: "Paso 5 (escala salarial) y Paso 6 (áreas)",
    purpose: "Definir los cargos de la entidad vinculando su área, categoría ocupacional, grupo salarial y reglas de documentación o CLA.",
    scope: "entity",
    screenshots: [
      {
        code: "18_cargos",
        title: "Pestaña Cargos en Configuración de plantilla",
        imagePath: "/assets/aistudio/18_cargos_53f01a49.jpg",
        caption: "Catálogo de cargos agrupado por área con su grupo salarial, importe y categoría.",
        markers: [
          { number: "1", label: "Pestaña Cargos" },
          { number: "2", label: "Botón + Nuevo cargo" },
        ],
      },
      {
        code: "19_nuevo_cargo_1",
        title: "Nuevo cargo (parte 1): Información general",
        imagePath: "/assets/aistudio/19_nuevo_cargo_1_af1b1246.jpg",
        caption: "Nombre, orden, área y comienzo de la clasificación laboral.",
        markers: [
          { number: "1", label: "Campo Nombre *" },
          { number: "2", label: "Campo Orden" },
          { number: "3", label: "Selector Área *" },
          { number: "4", label: "Selector Categoría ocupacional *" },
        ],
      },
      {
        code: "20_nuevo_cargo_2",
        title: "Nuevo cargo (parte 2): Preparación y Retribución",
        imagePath: "/assets/aistudio/20_nuevo_cargo_2_b7476796.jpg",
        caption: "Niveles de preparación admitidos, profesión requerida y grupo salarial.",
        markers: [
          { number: "5", label: "Casillas Nivel de Preparación" },
          { number: "6", label: "Campo Profesión u oficio requerido" },
          { number: "7", label: "Selector Grupo salarial *" },
        ],
      },
      {
        code: "21_nuevo_cargo_3",
        title: "Nuevo cargo (parte 3): CLA y Documentación del cargo",
        imagePath: "/assets/aistudio/21_nuevo_cargo_3_0bc00c02.jpg",
        caption: "Marcadores de Condiciones anormales, Cuadro y Especialista Principal.",
        markers: [
          { number: "8", label: "Casilla Condiciones anormales (CLA)" },
          { number: "9", label: "Casilla Cuadro" },
          { number: "10", label: "Casilla Especialista Principal" },
          { number: "11", label: "Botón Crear cargo" },
        ],
      },
      {
        code: "22_nuevo_cargo_cla",
        title: "Opciones de Condiciones Laborales Anormales (CLA)",
        imagePath: "/assets/aistudio/22_nuevo_cargo_cla_2615d786.jpg",
        caption: "Subopciones Pago diurno y Pago nocturno al marcar Condiciones anormales.",
        markers: [
          { number: "1", label: "Casillas Pago diurno y Pago nocturno" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "En Configuración de plantilla, cambie a la pestaña [1] Cargos y pulse [2] + Nuevo cargo (captura 18).",
          "Complete Información general y Clasificación laboral (captura 19 y captura 20): [1] Nombre *, [2] Orden, [3] Área *, [4] Categoría ocupacional * (Cuadro, Técnico, Administrativo, Servicio u Operario), [5] Nivel de Preparación (puede marcar una o varias casillas), [6] Profesión u oficio requerido y [7] Grupo salarial *.",
          "Si el cargo tiene Condiciones Laborales Anormales (CLA), marque [8] Condiciones anormales (captura 21). Se desplegarán [1] Pago diurno (pide Pago por hora diurna en CUP/h) y Pago nocturno (permite configurar Tramo nocturno 1 y Tramo nocturno 2 con Desde, Hasta y Pago por hora en CUP/h) (captura 22).",
          "En Documentación del cargo (captura 21), marque [9] Cuadro si este cargo no genera contrato al contratar sino solo movimiento de nómina, o [10] Especialista Principal si requiere Resolución en lugar de contrato.",
          "Pulse [11] Crear cargo.",
        ],
      },
    ],
    checkResult: [
      "El diálogo se cierra y el cargo aparece listado bajo su área mostrando el grupo salarial asignado, el importe en CUP, la categoría ocupacional y el estado «Activo».",
    ],
    keepInMind: [
      "CLA es independiente de la nocturnidad general: las tarifas de CLA pertenecen al cargo y se aplican automáticamente en Prenómina.",
      "Un cargo marcado como Cuadro o Especialista Principal cambia los documentos exigidos al contratar en el Paso 16.",
    ],
  },
  {
    stepNumber: 8,
    id: "paso-8",
    phaseId: "B",
    phaseTitle: "Fase B. Estructura de la entidad",
    title: "Puestos",
    shortTitle: "8. Puestos",
    where: "Ajustes > Configuración de plantilla > pestaña Puestos",
    route: "/settings/staffing",
    needsBefore: "Paso 7 (cargos creados)",
    purpose: "Definir los puestos autorizados de la plantilla a partir de los cargos, con plazas, lugar, jornada y horario.",
    scope: "entity",
    screenshots: [
      {
        code: "23_puestos",
        title: "Pestaña Puestos en Configuración de plantilla",
        imagePath: "/assets/aistudio/23_puestos_1d29ec74.jpg",
        caption: "Listado de puestos autorizados con capacidad, salario, horario y botón Exportar Anexo 14.",
        markers: [
          { number: "1", label: "Pestaña Puestos" },
          { number: "2", label: "Botón + Nuevo puesto (junto a Exportar Anexo 14)" },
        ],
      },
      {
        code: "24_nuevo_puesto_1",
        title: "Nuevo puesto (parte 1): Cargo, nombre y capacidad",
        imagePath: "/assets/aistudio/24_nuevo_puesto_1_6ea2ea73.jpg",
        caption: "Selección de cargo base y número de plazas autorizadas.",
        markers: [
          { number: "1", label: "Selector Cargo *" },
          { number: "2", label: "Campo Nombre del puesto *" },
          { number: "3", label: "Campo No. de puestos (cantidad autorizada) *" },
        ],
      },
      {
        code: "25_nuevo_puesto_2",
        title: "Nuevo puesto (parte 2): Ubicación y Jornada",
        imagePath: "/assets/aistudio/25_nuevo_puesto_2_678c59a3.jpg",
        caption: "Lugar de trabajo, horas diarias/semanales/mensuales y minutos de descanso.",
        markers: [
          { number: "4", label: "Campo Lugar de trabajo *" },
          { number: "5", label: "Campos Horas diarias *, Horas semanales * y Horas mensuales *" },
          { number: "6", label: "Campo Descanso (minutos) *" },
        ],
      },
      {
        code: "26_nuevo_puesto_3",
        title: "Nuevo puesto (parte 3): Horario habitual",
        imagePath: "/assets/aistudio/26_nuevo_puesto_3_34a7591a.jpg",
        caption: "Días de la semana, franja horaria Desde/Hasta y guardado del puesto.",
        markers: [
          { number: "7", label: "Botones de días L a D" },
          { number: "8", label: "Campos Desde y Hasta" },
          { number: "9", label: "Botón + Añadir horario" },
          { number: "10", label: "Botón Crear puesto" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "En Configuración de plantilla, abra la pestaña [1] Puestos y pulse [2] + Nuevo puesto (captura 23).",
          "En Información general y Capacidad (captura 24): elija [1] Cargo * (hereda automáticamente área y grupo salarial), escriba [2] Nombre del puesto * y defina [3] No. de puestos (cantidad autorizada) *.",
          "En Ubicación y Jornada (captura 25): indique [4] Lugar de trabajo *, complete por separado [5] Horas diarias *, Horas semanales * y Horas mensuales *, e indique [6] Descanso (minutos) *.",
          "En Horario habitual (captura 26): marque los días [7] (L, M, X, J, V, S, D), escriba el rango [8] Desde y Hasta y pulse [9] + Añadir horario. Repita si hay días con otro horario (por ejemplo sábado distinto).",
          "Si hace falta, agregue Observaciones del horario y pulse [10] Crear puesto.",
        ],
      },
    ],
    checkResult: [
      "El diálogo se cierra y el puesto aparece en la lista con su cantidad autorizada, lugar, jornada y salario.",
    ],
    keepInMind: [
      "Las horas mensuales se guardan tal como usted las escribe (por ejemplo 190.6); no se calculan multiplicando las semanales.",
      "Para un puesto de turno nocturno que cruza medianoche, indique una hora Hasta anterior a Desde (por ejemplo 20:00 a 04:00).",
    ],
  },
  {
    stepNumber: 9,
    id: "paso-9",
    phaseId: "B",
    phaseTitle: "Fase B. Estructura de la entidad",
    title: "Funciones",
    shortTitle: "9. Funciones",
    where: "Ajustes > Funciones / contenido de trabajo",
    route: "/settings/work-contents",
    needsBefore: "Paso 8 (puestos creados)",
    purpose: "Configurar uno o varios perfiles de funciones para cada puesto existente y usarlos en contratos y vinculaciones.",
    scope: "entity",
    screenshots: [
      {
        code: "27_funciones",
        title: "Listado de Funciones / contenido de trabajo",
        imagePath: "/assets/aistudio/27_funciones_d444614b.jpg",
        caption: "Indicador de puestos con funciones configuradas y botón para añadir nuevas.",
        markers: [
          { number: "1", label: "Botón + Nueva función" },
          { number: "2", label: "Tarjeta Puestos con funciones" },
        ],
      },
      {
        code: "28_nueva_funcion",
        title: "Diálogo Nueva Función / contenido de trabajo",
        imagePath: "/assets/aistudio/28_nueva_funcion_30404736.jpg",
        caption: "Asociación de un perfil de responsabilidades a un puesto existente.",
        markers: [
          { number: "1", label: "Selector Puesto existente *" },
          { number: "2", label: "Campo Nombre de las funciones *" },
          { number: "3", label: "Área de texto Funciones / contenido de trabajo *" },
          { number: "4", label: "Botón Crear funciones" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "Entre a Ajustes > Funciones / contenido de trabajo (captura 10 [9]).",
          "Pulse [1] + Nueva función (captura 27).",
          "En el diálogo (captura 28), seleccione [1] Puesto existente *, ajuste o personalice [2] Nombre de las funciones * (se prellena con el nombre del puesto) y redacte en [3] Funciones / contenido de trabajo * las tareas y responsabilidades del perfil.",
          "Pulse [4] Crear funciones.",
        ],
      },
    ],
    checkResult: [
      "Aparece el aviso «Funciones / contenido de trabajo creadas correctamente.», el perfil queda «Activo» y el contador [2] Puestos con funciones aumenta (captura 27).",
    ],
    keepInMind: [
      "Puede crear más de un perfil de funciones para un mismo puesto si distintos trabajadores cumplen responsabilidades diferentes.",
      "Un puesto sin al menos una función creada no permite completar contrataciones ni vinculaciones a plantilla.",
    ],
  },

  // =========================================================================
  // FASE C: CONTRATOS Y PAGOS (10–13)
  // =========================================================================
  {
    stepNumber: 10,
    id: "paso-10",
    phaseId: "C",
    phaseTitle: "Fase C. Contratos y pagos",
    title: "Datos contractuales y representantes",
    shortTitle: "10. Datos contractuales y representantes",
    where: "Ajustes > Datos contractuales",
    route: "/settings/contract-data",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Registrar los datos legales de la entidad, su logotipo y las personas autorizadas para firmar contratos.",
    scope: "entity",
    screenshots: [
      {
        code: "29_datos_contractuales",
        title: "Datos contractuales de la entidad y logotipo",
        imagePath: "/assets/aistudio/29_datos_contractuales_cde7851b.jpg",
        caption: "Carga del logotipo e información jurídica y de domicilio laboral.",
        markers: [
          { number: "1", label: "Botón Subir logotipo" },
          { number: "2", label: "Campos Organismo al que pertenece y Rama" },
          { number: "3", label: "Campo Código de identificación laboral/organizacional" },
          { number: "4", label: "Campo Dirección" },
          { number: "5", label: "Selectores Provincia y Municipio" },
          { number: "6", label: "Campo Año de la Revolución" },
        ],
      },
      {
        code: "30_representantes",
        title: "Guardado y sección Representantes autorizados",
        imagePath: "/assets/aistudio/30_representantes_cf356376.jpg",
        caption: "Botón de guardado contractual y gestión de cargos de representación (máximo 2 activos).",
        markers: [
          { number: "1", label: "Botón Guardar datos contractuales" },
          { number: "2", label: "Botón + Agregar cargo de representación" },
          { number: "3", label: "Botón Cambiar representante" },
        ],
      },
      {
        code: "31_nuevo_representante",
        title: "Diálogo Nuevo cargo de representación",
        imagePath: "/assets/aistudio/31_nuevo_representante_bd0fdf89.jpg",
        caption: "Registro del cargo de firma, nombre completo y fecha de inicio en el cargo.",
        markers: [
          { number: "1", label: "Campo Cargo de representación *" },
          { number: "2", label: "Campo Nombre de la persona *" },
          { number: "3", label: "Campo Fecha desde la que ocupa el cargo *" },
          { number: "4", label: "Botón Crear cargo" },
        ],
      },
    ],
    procedures: [
      {
        title: "Parte 1: Datos contractuales y logotipo",
        items: [
          "Entre a Ajustes > Datos contractuales (captura 11 [10]).",
          "Si cuenta con el logotipo oficial (PNG, JPG o WebP hasta 5 MB), pulse [1] Subir logotipo (captura 29).",
          "Complete [2] Organismo al que pertenece y Rama, [3] Código de identificación laboral/organizacional, [4] Dirección, [5] Provincia y Municipio, y [6] Año de la Revolución (texto libre tal como desea verlo en contratos, p. ej. 68).",
          "Pulse [1] Guardar datos contractuales (captura 30).",
        ],
      },
      {
        title: "Parte 2: Representantes autorizados",
        items: [
          "En el bloque inferior Representantes autorizados, pulse [2] + Agregar cargo de representación (captura 30).",
          "Rellene (captura 31): [1] Cargo de representación *, [2] Nombre de la persona * y [3] Fecha desde la que ocupa el cargo *.",
          "Pulse [4] Crear cargo.",
          "Cuando cambie la persona que ocupa ese cargo en el futuro, use [3] Cambiar representante (captura 30) para registrar la fecha efectiva sin alterar contratos ya firmados.",
        ],
      },
    ],
    checkResult: [
      "Aparecen los avisos «Datos contractuales actualizados.» y «Cargo de representación creado.», y el representante queda listado como «REPRESENTANTE ACTUAL» con su fecha de inicio.",
    ],
    keepInMind: [
      "Puede mantener un máximo de 2 cargos de representación activos por entidad.",
      "La fecha desde la que ocupa el cargo determina qué representante está vigente en la fecha de firma de cada contrato.",
    ],
  },
  {
    stepNumber: 11,
    id: "paso-11",
    phaseId: "C",
    phaseTitle: "Fase C. Contratos y pagos",
    title: "Antigüedad y categoría académica",
    shortTitle: "11. Antigüedad y categoría académica",
    where: "Ajustes > Escala de pago de antigüedad",
    route: "/settings/tenure-scale",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Configurar los tramos de pago por años de servicio y los importes mensuales por Máster y Doctor.",
    scope: "entity",
    screenshots: [
      {
        code: "32_antiguedad",
        title: "Escala de pago de antigüedad y Categoría académica",
        imagePath: "/assets/aistudio/32_antiguedad_69a90b4b.jpg",
        caption: "Tabla de tramos continuos e importes mensuales por Máster y Doctor.",
        markers: [
          { number: "1", label: "Botón + Nuevo tramo" },
          { number: "2", label: "Tabla de tramos configurados" },
          { number: "3", label: "Campos Máster y Doctor (CUP)" },
          { number: "4", label: "Botón Guardar categoría académica" },
        ],
      },
      {
        code: "33_nuevo_tramo",
        title: "Diálogo Nuevo tramo de antigüedad",
        imagePath: "/assets/aistudio/33_nuevo_tramo_19d2d6ad.jpg",
        caption: "Definición de rango Desde / Hasta (o Sin límite) y total a pagar en CUP.",
        markers: [
          { number: "1", label: "Desde (número y Meses/Años)" },
          { number: "2", label: "Hasta (número y Meses/Años)" },
          { number: "3", label: "Casilla Sin límite" },
          { number: "4", label: "Campo Total a pagar *" },
          { number: "5", label: "Botón Crear tramo" },
        ],
      },
    ],
    procedures: [
      {
        title: "Tramos de antigüedad",
        items: [
          "Entre a Ajustes > Escala de pago de antigüedad (captura 11 [11]).",
          "Pulse [1] + Nuevo tramo (captura 32).",
          "En el formulario (captura 33), indique [1] Desde y [2] Hasta en Meses o Años (para el último tramo marque [3] Sin límite), escriba [4] Total a pagar * en CUP y pulse [5] Crear tramo.",
        ],
      },
      {
        title: "Pago por categoría académica",
        items: [
          "En el bloque inferior Pago por categoría académica (captura 32), introduzca los importes mensuales en CUP para [3] Máster y Doctor.",
          "Pulse [4] Guardar.",
        ],
      },
    ],
    checkResult: [
      "Aparecen el aviso «Tramo de antigüedad creado correctamente.» en [2] y la alerta «Configuración de pago por categoría académica guardada correctamente.».",
    ],
    keepInMind: [
      "Los tramos deben ser continuos: el «Desde» de cada tramo debe coincidir con el «Hasta» del anterior (por ejemplo: 0 meses a 5 años, 5 años a 6 años, 6 años Sin límite).",
      "Si una persona posee Máster y Doctor a la vez, la aplicación aplica únicamente el importe de Doctor. Dejar un campo vacío lo mantiene «No configurado» (un 0 se guarda como configurado sin pago).",
    ],
  },
  {
    stepNumber: 12,
    id: "paso-12",
    phaseId: "C",
    phaseTitle: "Fase C. Contratos y pagos",
    title: "Calendario anual",
    shortTitle: "12. Calendario anual",
    where: "Ajustes > Calendario anual",
    route: "/settings/annual-calendar",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Cargar los días feriados del año para descontarlos de la prenómina ordinaria y habilitar prenóminas de feriados.",
    scope: "entity",
    screenshots: [
      {
        code: "34_calendario",
        title: "Calendario anual de días feriados",
        imagePath: "/assets/aistudio/34_calendario_617c2d54.jpg",
        caption: "Selector de año, precarga de feriados nacionales y alta manual de feriados.",
        markers: [
          { number: "1", label: "Selector Año del calendario" },
          { number: "2", label: "Botón Precargar feriados nacionales" },
          { number: "3", label: "Botón + Añadir feriado" },
        ],
      },
      {
        code: "35_anadir_feriado",
        title: "Diálogo Añadir día feriado",
        imagePath: "/assets/aistudio/35_anadir_feriado_eeee34f8.jpg",
        caption: "Registro manual de un día feriado o receso laboral autorizado.",
        markers: [
          { number: "1", label: "Campo Fecha del feriado" },
          { number: "2", label: "Campo Nombre del feriado" },
          { number: "3", label: "Botón Añadir feriado" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "Entre a Ajustes > Calendario anual (captura 11 [12]).",
          "Seleccione el [1] Año del calendario en curso (captura 34).",
          "Pulse [2] Precargar feriados nacionales para incorporar automáticamente los feriados oficiales del año.",
          "Si necesita añadir un feriado adicional o receso autorizado, pulse [3] + Añadir feriado, indique [1] Fecha del feriado, [2] Nombre del feriado y opcionalmente Observaciones, y pulse [3] Añadir feriado (captura 35).",
        ],
      },
    ],
    checkResult: [
      "Aparece el aviso con el total de feriados añadidos, se actualiza el contador de días feriados y quedan listados para el año seleccionado.",
    ],
    keepInMind: [
      "Los cambios en el calendario anual actualizan automáticamente las prenóminas en estado Borrador de ese mes.",
    ],
  },
  {
    stepNumber: 13,
    id: "paso-13",
    phaseId: "C",
    phaseTitle: "Fase C. Contratos y pagos",
    title: "Plantillas documentales",
    shortTitle: "13. Plantillas documentales",
    where: "Ajustes > Plantillas documentales",
    route: "/settings/document-templates",
    needsBefore: "Modelos oficiales en Word (.doc o .docx) y Excel (.xlsx)",
    purpose: "Subir los modelos oficiales de la entidad, insertar los marcadores de datos variables y activar cada plantilla para su emisión.",
    scope: "entity",
    screenshots: [
      {
        code: "36_plantillas_listado",
        title: "Listado de Plantillas documentales",
        imagePath: "/assets/aistudio/36_plantillas_listado_0b72ccf0.jpg",
        caption: "Agrupación por tipo de documento, estado de versión activa y acceso a configuración.",
        markers: [
          { number: "1", label: "Botón + Nueva plantilla" },
          { number: "2", label: "Etiqueta Activa · v1" },
          { number: "3", label: "Botón Abrir -> para configurar la plantilla" },
        ],
      },
      {
        code: "37_nueva_plantilla",
        title: "Diálogo Nueva plantilla documental",
        imagePath: "/assets/aistudio/37_nueva_plantilla_20aaf023.jpg",
        caption: "Selección de tipo documental, nombre, vigencia inicial y carga del archivo original.",
        markers: [
          { number: "1", label: "Selector Tipo de documento *" },
          { number: "2", label: "Campo Nombre de la plantilla *" },
          { number: "3", label: "Campo Fecha de vigencia inicial" },
          { number: "4", label: "Botón Subir documento Word / Excel original *" },
        ],
      },
      {
        code: "38_plantilla_instrucciones",
        title: "Cómo configurar la plantilla en Word / Excel",
        imagePath: "/assets/aistudio/38_plantilla_instrucciones_46c6f34c.jpg",
        caption: "Instrucciones paso a paso y ejemplo de reemplazo de datos fijos por variables.",
        markers: [
          { number: "1", label: "Guía de 7 pasos para insertar marcadores" },
        ],
      },
      {
        code: "39_plantilla_archivos",
        title: "Archivos de la versión y panel Versiones",
        imagePath: "/assets/aistudio/39_plantilla_archivos_638c293a.jpg",
        caption: "Descarga del archivo original, carga del archivo configurado, reanálisis y activación.",
        markers: [
          { number: "1", label: "Botón Descargar documento original" },
          { number: "2", label: "Bloque Documento configurado" },
          { number: "3", label: "Botón Analizar de nuevo" },
          { number: "4", label: "Panel Versiones (Activar / Desactivar / Nueva versión)" },
        ],
      },
      {
        code: "40_plantilla_validacion",
        title: "Validación y variables requeridas",
        imagePath: "/assets/aistudio/40_plantilla_validacion_c471c76a.jpg",
        caption: "Confirmación verde «Plantilla lista para activar» y conteo de variables válidas.",
        markers: [
          { number: "1", label: "Banner Plantilla lista para activar" },
          { number: "2", label: "Conteo de Variables encontradas, Válidas, Desconocidas e Incompatibles" },
        ],
      },
    ],
    procedures: [
      {
        title: "1. Crear la plantilla con el archivo original",
        items: [
          "Entre a Ajustes > Plantillas documentales (captura 11 [13]) y pulse [1] + Nueva plantilla (captura 36).",
          "En el formulario (captura 37): elija [1] Tipo de documento * (Contrato por Tiempo Determinado, Contrato por Tiempo Indeterminado, Anexo al Contrato de Trabajo, SC-4-04 Vacaciones, SC-4-04 Certificados Médicos, Resolución o Movimiento de Nómina), escriba [2] Nombre de la plantilla *, indique [3] Fecha de vigencia inicial (opcional: si queda vacía tomará la fecha del día al activar) y suba en [4] Documento Word original * o Plantilla Excel original * el modelo oficial intacto.",
          "Pulse Crear plantilla.",
        ],
      },
      {
        title: "2. Configurar marcadores, validar y activar",
        items: [
          "En el listado, abra la plantilla creada con [3] Abrir -> (captura 36) y lea [1] Cómo configurar la plantilla (captura 38).",
          "Descargue el documento original con [1] Descargar en Archivos de la versión 1 (captura 39), ábralo en Word o Excel, reemplace únicamente los valores variables por los marcadores del catálogo inferior y guárdelo como .docx (o .xlsx en Movimiento de Nómina).",
          "Suba el archivo editado en [2] Documento configurado y pulse [3] Analizar de nuevo si fuera necesario.",
          "Verifique en Validación de la plantilla (captura 40) que aparece [1] «Plantilla lista para activar» con [2] Desconocidas = 0 e Incompatibles = 0.",
          "En el panel lateral [4] Versiones (captura 39), pulse Activar.",
        ],
      },
    ],
    checkResult: [
      "En el listado principal (captura 36), la plantilla muestra la etiqueta verde [2] «Activa · v1».",
    ],
    keepInMind: [
      "Los 7 tipos documentales oficiales usan prefijos propios en sus marcadores: Contrato Determinado/Indeterminado (c.), Anexo (a.), SC-4-04 Vacaciones y Certificados Médicos (s.), Resolución (r.) y Movimiento de Nómina (m.).",
      "Se admiten archivos .doc como original, pero para analizar marcadores automáticamente y activar el documento configurado es obligatorio subirlo en formato .docx (o .xlsx para Movimiento de Nómina).",
      "Las plantillas nunca se eliminan físicamente: si necesita cambios sobre una versión ya activa, use «Nueva versión» en el panel Versiones (captura 39 [4]).",
    ],
  },

  // =========================================================================
  // FASE D: PERSONAS Y CIERRE (14–16)
  // =========================================================================
  {
    stepNumber: 14,
    id: "paso-14",
    phaseId: "D",
    phaseTitle: "Fase D. Personas y cierre",
    title: "Roles y usuarios",
    shortTitle: "14. Roles y usuarios",
    where: "Ajustes > Roles y permisos / Ajustes > Usuarios",
    route: "/settings/roles",
    needsBefore: "Paso 4 (estar dentro de la entidad)",
    purpose: "Definir qué permisos tendrá cada perfil interno y asignar o invitar a las personas que operarán la entidad.",
    scope: "entity",
    screenshots: [
      {
        code: "41_roles",
        title: "Roles y permisos internos de la entidad",
        imagePath: "/assets/aistudio/41_roles_3f69b9b5.jpg",
        caption: "Listado de roles propios de la entidad, incluido el rol protegido Administrador.",
        markers: [
          { number: "1", label: "Botón + Nuevo rol" },
          { number: "2", label: "Botón Ver permisos en el rol Administrador" },
        ],
      },
      {
        code: "42_nuevo_rol",
        title: "Diálogo Nuevo rol interno de la entidad",
        imagePath: "/assets/aistudio/42_nuevo_rol_ad9519fa.jpg",
        caption: "Formulario de creación de rol con selección granular de permisos por módulo.",
        markers: [
          { number: "1", label: "Campo Nombre" },
          { number: "2", label: "Selector Estado (Activo)" },
          { number: "3", label: "Casillas de Permisos internos de la entidad" },
        ],
      },
      {
        code: "43_usuarios",
        title: "Usuarios de la entidad",
        imagePath: "/assets/aistudio/43_usuarios_9979b369.jpg",
        caption: "Diferencia entre Acceso directo en la entidad y Acceso heredado desde entidad superior.",
        markers: [
          { number: "1", label: "Botón Gestionar acceso e invitar" },
        ],
      },
      {
        code: "44_asignar_o_invitar",
        title: "Diálogo Asignar usuario o Invitar a esta entidad",
        imagePath: "/assets/aistudio/44_asignar_o_invitar_f8c32c01.jpg",
        caption: "Asignación de usuarios existentes o envío de invitación por correo electrónico.",
        markers: [
          { number: "1", label: "Bloque Asignar usuario (Usuario, Rol, Alcance)" },
          { number: "2", label: "Bloque Invitar a esta entidad (Email, Rol, Alcance)" },
        ],
      },
    ],
    procedures: [
      {
        title: "1. Crear los roles necesarios",
        items: [
          "Entre a Ajustes > Roles y permisos (captura 11 [14]).",
          "Verifique el rol precreado «Administrador» (puede revisar sus capacidades en [2] Ver permisos) y, para perfiles con acceso limitado, pulse [1] + Nuevo rol (captura 41).",
          "En el formulario (captura 42), escriba [1] Nombre, deje [2] Estado en Activo, marque las casillas en [3] Permisos internos de la entidad y guarde.",
        ],
      },
      {
        title: "2. Asignar o invitar usuarios",
        items: [
          "Vaya a Ajustes > Usuarios (captura 11 [14]) y pulse [1] Gestionar acceso e invitar (captura 43).",
          "Si la persona ya tiene cuenta en el cliente, en [1] Asignar usuario (captura 44) elija Usuario, Rol y Alcance («Solo esta entidad» o incluir descendientes) y pulse Asignar acceso.",
          "Si la persona es nueva, en [2] Invitar a esta entidad (captura 44) escriba su Email, elija Rol y Alcance y pulse Registrar invitación.",
        ],
      },
    ],
    checkResult: [
      "Aparecen los avisos «Rol creado correctamente en esta entidad.» y «Acceso asignado correctamente.» / «Invitación registrada.», y el usuario aparece bajo Acceso directo.",
    ],
    keepInMind: [
      "Cada entidad con Cuenta SiteCorp gestiona sus propios roles; el único rol creado automáticamente en todas es Administrador.",
      "El rol define qué puede hacer la persona y el alcance define en qué entidades puede hacerlo.",
    ],
  },
  {
    stepNumber: 15,
    id: "paso-15",
    phaseId: "D",
    phaseTitle: "Fase D. Personas y cierre",
    title: "Trabajadores actuales",
    shortTitle: "15. Trabajadores actuales",
    where: "Ajustes > Carga inicial de trabajadores y Plantilla",
    route: "/settings/initial-import",
    needsBefore: "Pasos 8 y 9 (puestos y funciones creados, si ya los va a vincular)",
    purpose: "Cargar por lote los trabajadores que ya pertenecen a la entidad y vincularlos a sus puestos de plantilla.",
    scope: "entity",
    screenshots: [
      {
        code: "45_carga_inicial",
        title: "Carga inicial de trabajadores",
        imagePath: "/assets/aistudio/45_carga_inicial_8f38daa0.jpg",
        caption: "Descarga de plantilla Excel oficial, validación previa e inicio de migración.",
        markers: [
          { number: "1", label: "Botón Descargar plantilla Excel" },
          { number: "2", label: "Selector Archivo Excel" },
          { number: "3", label: "Botón Validar" },
          { number: "4", label: "Botón Iniciar migración" },
        ],
      },
      {
        code: "46_pendientes_de_vinculacion",
        title: "Pendientes de vinculación en Plantilla",
        imagePath: "/assets/aistudio/46_pendientes_de_vinculacion_433bf61b.jpg",
        caption: "Listado inferior de trabajadores migrados pendientes de ubicar en un puesto.",
        markers: [
          { number: "1", label: "Sección Pendientes de vinculación" },
          { number: "2", label: "Botón Vincular a plantilla" },
        ],
      },
      {
        code: "47_vincular_a_plantilla",
        title: "Diálogo Vincular a plantilla",
        imagePath: "/assets/aistudio/47_vincular_a_plantilla_7d115cde.jpg",
        caption: "Asignación del trabajador histórico al puesto disponible y sus funciones.",
        markers: [
          { number: "1", label: "Selector Modo de Vinculación" },
          { number: "2", label: "Selector Puesto con capacidad disponible" },
          { number: "3", label: "Selector Funciones / contenido de trabajo" },
          { number: "4", label: "Botón Vincular a plantilla" },
        ],
      },
    ],
    procedures: [
      {
        title: "1. Migrar los trabajadores existentes",
        items: [
          "Entre a Ajustes > Carga inicial de trabajadores (captura 10 [15]). Si prefiere registrar una sola persona, use Migración individual arriba a la derecha.",
          "Pulse [1] Descargar plantilla Excel (captura 45) y complétela con los datos de los trabajadores actuales respetando las listas desplegables del archivo.",
          "Suba el archivo en [2] Seleccionar archivo, pulse primero [3] Validar para revisar posibles errores sin crear registros, y cuando esté correcto pulse [4] Iniciar migración.",
        ],
      },
      {
        title: "2. Vincularlos a un puesto en Plantilla",
        items: [
          "Abra Plantilla en el menú lateral y baje hasta [1] Pendientes de vinculación (captura 46).",
          "Pulse [2] Vincular a plantilla en la fila del trabajador.",
          "En el diálogo (captura 47), elija [1] Modo de Vinculación (Selección Manual o Asignación Automática por Cargo/Área), seleccione [2] Puesto con capacidad disponible y [3] Funciones / contenido de trabajo, y pulse [4] Vincular a plantilla.",
        ],
      },
    ],
    checkResult: [
      "El trabajador sale de «Pendientes de vinculación», ocupa una plaza en la tabla de Plantilla y conserva su fecha histórica de incorporación.",
    ],
    keepInMind: [
      "«Vincular a plantilla» no crea un contrato nuevo ni emite documentos: solo ubica a un trabajador ya existente en su puesto actual.",
      "Para nuevas incorporaciones o contrataciones formales use siempre el módulo Contratación (Paso 16).",
    ],
  },
  {
    stepNumber: 16,
    id: "paso-16",
    phaseId: "D",
    phaseTitle: "Fase D. Personas y cierre",
    title: "Comprobación final",
    shortTitle: "16. Comprobación final",
    where: "Personas > Candidatos y Contratación",
    route: "/hiring",
    needsBefore: "Pasos 5 a 13 concluidos en la entidad",
    purpose: "Confirmar que toda la configuración permite contratar a una persona de principio a fin sin avisos ni bloqueos.",
    scope: "entity",
    screenshots: [
      {
        code: "48_candidatos",
        title: "Personas > Candidatos",
        imagePath: "/assets/aistudio/48_candidatos_b375c4f7.jpg",
        caption: "Registro manual o mediante enlace público y QR de candidatos de la entidad.",
        markers: [
          { number: "1", label: "Botón + Nuevo candidato" },
          { number: "2", label: "Botón Enlace y QR para autoregistro" },
        ],
      },
      {
        code: "49_contratacion",
        title: "Módulo Contratación",
        imagePath: "/assets/aistudio/49_contratacion_e76f312c.jpg",
        caption: "Puestos con vacantes disponibles y acción para cubrir plaza.",
        markers: [
          { number: "1", label: "Botón + Cubrir puesto en un puesto con vacantes" },
        ],
      },
      {
        code: "50_cubrir_puesto",
        title: "Diálogo Cubrir puesto (selección de persona y funciones)",
        imagePath: "/assets/aistudio/50_cubrir_puesto_53238eb5.jpg",
        caption: "Búsqueda de candidato o trabajador elegible y elección del perfil de funciones.",
        markers: [
          { number: "1", label: "Bloque PERSONA (buscador y selección)" },
          { number: "2", label: "Selector Funciones / contenido de trabajo" },
        ],
      },
      {
        code: "51_preparacion_contractual",
        title: "Bloque Preparación contractual",
        imagePath: "/assets/aistudio/51_preparacion_contractual_5f15330e.jpg",
        caption: "Lista de comprobación automática de datos antes de confirmar la contratación.",
        markers: [
          { number: "1", label: "Panel PREPARACIÓN CONTRACTUAL con marcas verdes o avisos" },
          { number: "2", label: "Botón Confirmar contratación (se habilita cuando todo está completo)" },
        ],
      },
    ],
    procedures: [
      {
        items: [
          "Si no hay candidatos registrados todavía, vaya a Personas > Candidatos (captura 48), pulse [1] Nuevo candidato (o comparta [2] Enlace y QR) y registre a la persona con sus datos obligatorios.",
          "Entre a Contratación en el menú lateral y pulse [1] Cubrir puesto en un puesto con vacantes (captura 49).",
          "En el formulario Cubrir puesto (captura 50): busque y seleccione a la persona en [1] PERSONA y elija sus [2] Funciones / contenido de trabajo.",
          "Complete la Fecha de incorporación * y los campos contractuales correspondientes (Tipo de contrato *, Inicio del contrato *, Fecha de firma, Lugar de firma, Forma de pago y Representante que suscribe el contrato *).",
          "Revise el bloque [1] PREPARACIÓN CONTRACTUAL (captura 51): todos los puntos (Datos personales, Entidad, Cargo, Puesto y jornada, Representante y Condiciones contractuales) deben verse con marca verde.",
          "Pulse [2] Confirmar contratación (en caso de prueba real) o Cancelar si solo estaba verificando la preparación.",
        ],
      },
    ],
    checkResult: [
      "En «Preparación contractual» todas las comprobaciones aparecen en verde y, si confirma una contratación real, se crea el trabajador en el padrón, disminuye en 1 la vacante del puesto y se genera su documento contractual en la pestaña Documentos.",
    ],
    keepInMind: [
      "Si el puesto corresponde a un cargo marcado como «Cuadro», solo pedirá la Fecha de incorporación * (no genera contrato).",
      "Si el cargo está marcado como «Especialista Principal», pedirá los datos de la Resolución y el botón mostrará «Confirmar Resolución»; si es una reincorporación de un trabajador anterior, mostrará «Confirmar reincorporación».",
      "Cualquier punto en ámbar dentro de Preparación contractual indica exactamente qué paso previo falta completar.",
    ],
  },
]

export const CLOSING_CHECKLIST_ITEMS: ClosingChecklistItem[] = [
  {
    id: "chk-1",
    phaseId: "A",
    stepRef: 1,
    label: "Cliente creado y activo en Administración Global > Clientes",
    detail: "Visible en el Árbol organizativo con la etiqueta «Cliente activo».",
  },
  {
    id: "chk-2",
    phaseId: "A",
    stepRef: 2,
    label: "Todas las entidades del organigrama creadas con su régimen correcto",
    detail: "Presupuestada o Empresarial, y con «Cuenta SiteCorp» marcada solo en las entidades operativas.",
  },
  {
    id: "chk-3",
    phaseId: "A",
    stepRef: 3,
    label: "Plan inicial asignado y confirmado en cada entidad con Cuenta SiteCorp",
    detail: "Paquetes Básico, Prenómina y Capacitación y SST habilitados según contrato.",
  },
  {
    id: "chk-4",
    phaseId: "B",
    stepRef: 5,
    label: "Escala salarial y grupos activos en CUP listos",
    detail: "Escala empresarial creada con sus grupos (o escala global verificada en Presupuestada).",
  },
  {
    id: "chk-5",
    phaseId: "B",
    stepRef: 6,
    label: "Áreas y subáreas organizativas creadas y activas",
    detail: "Con su orden configurado para pantalla e informes.",
  },
  {
    id: "chk-6",
    phaseId: "B",
    stepRef: 7,
    label: "Cargos creados y vinculados a su área, categoría y grupo salarial",
    detail: "Con tarifas de CLA y marcas de Cuadro o Especialista Principal cuando aplique.",
  },
  {
    id: "chk-7",
    phaseId: "B",
    stepRef: 8,
    label: "Puestos creados con plazas autorizadas, lugar, jornada y horario",
    detail: "Horas diarias, semanales y mensuales completas en cada puesto.",
  },
  {
    id: "chk-8",
    phaseId: "B",
    stepRef: 9,
    label: "Funciones / contenido de trabajo definidas para los puestos activos",
    detail: "Cada puesto a cubrir cuenta con al menos un perfil de funciones activo.",
  },
  {
    id: "chk-9",
    phaseId: "C",
    stepRef: 10,
    label: "Datos contractuales, logotipo y representantes autorizados guardados",
    detail: "Organismo, rama, código laboral, domicilio, Año de la Revolución y hasta 2 cargos activos.",
  },
  {
    id: "chk-10",
    phaseId: "C",
    stepRef: 11,
    label: "Tramos continuos de antigüedad e importes de Máster y Doctor guardados",
    detail: "Sin huecos ni solapamientos entre tramos.",
  },
  {
    id: "chk-11",
    phaseId: "C",
    stepRef: 12,
    label: "Feriados del año cargados en Calendario anual",
    detail: "Feriados nacionales precargados y feriados propios añadidos si existen.",
  },
  {
    id: "chk-12",
    phaseId: "C",
    stepRef: 13,
    label: "Plantillas documentales subidas, validadas y activadas",
    detail: "Sin variables desconocidas ni incompatibles y versión «Activa» visible en el listado.",
  },
  {
    id: "chk-13",
    phaseId: "D",
    stepRef: 14,
    label: "Roles internos configurados y usuarios asignados o invitados",
    detail: "Cada persona cuenta con su rol y alcance correcto en la entidad.",
  },
  {
    id: "chk-14",
    phaseId: "D",
    stepRef: 16,
    label: "Trabajadores actuales cargados (si aplica) y comprobación final en verde",
    detail: "Bloque «Preparación contractual» completo en verde al abrir Cubrir puesto.",
  },
]

export const MANUAL_SECTIONS: ManualSection[] = [
  // --- VISTA 01: INICIO GLOBAL ---
  {
    id: "admin-dashboard",
    category: "global",
    title: "Panel de Inicio y Métricas Globales",
    subtitle: "Consola de mando de la Administración Global de SiteCorp",
    route: "/admin",
    realImagePath: "/assets/aistudio/Captura_de_pantalla_2026-10-30_a_las_4.01.27_p._m._323e09e0.png",
    rolesAllowed: ["Super Administrador de Plataforma", "Administrador de Plataforma"],
    permissionsRequired: ["platform_users.view", "organizations.view_all"],
    purpose: "Ofrecer una vista consolidada de clientes activos, inactivos y accesos directos de gestión global.",
    description: "Es la primera pantalla al iniciar sesión como administrador o gestor global. Permite comprobar el estado general de clientes y saltar rápidamente a Clientes, Planes por entidad, Usuarios de plataforma o Roles y permisos.",
    keyElements: [
      { name: "Menú Lateral Global", description: "Navegación entre Inicio, Clientes, Bolsa de Candidatos, Documentos, Historial, Plan, Manual de Gestor y Ajustes." },
      { name: "Tarjetas KPI de Clientes", description: "Contadores en tiempo real de Total de clientes, Clientes activos y Clientes inactivos." },
      { name: "Panel Acciones rápidas", description: "Accesos directos a Clientes, Planes por entidad, Usuarios de plataforma y Roles y permisos." },
    ],
    workflows: [
      {
        title: "Revisión diaria de la plataforma",
        steps: [
          "Ingrese a /admin para verificar el total de clientes activos.",
          "Use las Acciones rápidas para entrar a Clientes o Planes por entidad según la tarea del día.",
          "Consulte Historial cuando necesite revisar operaciones recientes.",
        ],
      },
    ],
    businessRules: [
      "Las cifras reflejan únicamente los clientes visibles según sus permisos de plataforma.",
    ],
    mockup: {
      headerTitle: "Administración Global",
      headerSubtitle: "Gestión de la plataforma SiteCorp",
      badges: ["Panel Global", "Acceso de Gestor"],
      kpis: [
        { label: "Total de clientes", value: "8", color: "default" },
        { label: "Clientes activos", value: "8", color: "success" },
        { label: "Clientes inactivos", value: "0", color: "warning" },
      ],
      actionButtons: ["Clientes", "Planes por entidad", "Usuarios de plataforma"],
      notes: "Vista de consulta de Administración Global.",
    },
  },

  // --- VISTA 02: HISTORIAL Y AUDITORÍA ---
  {
    id: "admin-history",
    category: "global",
    title: "Auditoría e Historial de Operaciones",
    subtitle: "Registro permanente de cambios y acciones realizadas en plataforma y entidades",
    route: "/admin/history",
    realImagePath: "/assets/aistudio/Captura_de_pantalla_2026-10-30_a_las_4.01.53_p._m._e7b42d32.png",
    rolesAllowed: ["Super Administrador de Plataforma", "Auditor Global"],
    permissionsRequired: ["audit.view"],
    purpose: "Consultar quién realizó cada cambio importante, cuándo ocurrió y en qué entidad tuvo lugar.",
    description: "Registra automáticamente acciones críticas como asignación o modificación de planes, contrataciones, cambios salariales y ajustes de roles sin posibilidad de edición manual.",
    keyElements: [
      { name: "Filtros de búsqueda", description: "Filtros por acción, año, rango de fechas (Desde / Hasta) y resultado." },
      { name: "Tabla de Eventos", description: "Muestra fecha y hora, módulo y acción ejecutada, usuario ejecutor y ámbito (Plataforma o Entidad)." },
    ],
    workflows: [
      {
        title: "Auditoría de un cambio de plan o contratación",
        steps: [
          "Entre a Historial desde el menú lateral global.",
          "Filtre por rango de fechas o tipo de acción y pulse Aplicar filtros.",
          "Verifique en la tabla el ejecutor, fecha y entidad afectada.",
        ],
      },
    ],
    businessRules: [
      "El historial es de solo lectura: ningún usuario puede modificar ni borrar eventos registrados.",
    ],
    mockup: {
      headerTitle: "Historial de Eventos",
      headerSubtitle: "Registro permanente de acciones del sistema",
      badges: ["Solo lectura"],
      tableColumns: ["Fecha y hora", "Módulo · acción", "Ejecutor", "Ámbito"],
      tableRows: [
        { "Fecha y hora": "30/10/2026 15:36", "Módulo · acción": "save_entity_plan", "Ejecutor": "Administrador SiteCorp", "Ámbito": "Entidad · Empresa QA Ficticia" },
      ],
      actionButtons: ["Limpiar", "Aplicar filtros"],
      notes: "Vista de consulta de auditoría global.",
    },
  },

  // --- VISTA 03: RESUMEN DE ENTIDAD ---
  {
    id: "entity-summary",
    category: "operativa",
    title: "Resumen de la Entidad",
    subtitle: "Tablero operativo con dotación activa, avisos pendientes y alertas contractuales",
    route: "/home",
    realImagePath: "/assets/aistudio/09_entidad_resumen_f15436ba.jpg",
    rolesAllowed: ["Administrador de Entidad", "Jefe de RRHH", "Supervisor de Operaciones"],
    permissionsRequired: ["organization.view", "workers.view"],
    purpose: "Ofrecer una foto en tiempo real de plazas cubiertas, vacantes, contratos próximos a vencer y avisos pendientes.",
    description: "Es la portada al entrar en una entidad mediante Gestionar. Permite alternar entre «Esta entidad» o «Entidad + descendientes» y revisar tanto la «Vista general» como los «Reportes».",
    keyElements: [
      { name: "Selector de Ámbito y Pestañas", description: "Alterna entre Esta entidad / Entidad + descendientes y Vista general / Reportes." },
      { name: "Banners de Avisos Pendientes", description: "Alertas de Altas y Bajas con información pendiente, Capacitación inicial pendiente y Avisos de SST con enlace «Gestionar en ficha»." },
      { name: "Indicadores y Vencimientos", description: "Resumen de trabajadores activos, plazas autorizadas, vacantes, contratos por vencer y cumplimiento de SST." },
    ],
    workflows: [
      {
        title: "Revisión diaria del estado de la entidad",
        steps: [
          "Ingrese a Resumen al abrir la entidad.",
          "Revise si existen avisos amarillos de capacitación inicial o SST para nuevas contrataciones.",
          "Use los accesos directos para atender fichas incompletas o contratos próximos a vencer.",
        ],
      },
    ],
    businessRules: [
      "Los indicadores se actualizan automáticamente con cada contratación, vinculación o baja registrada.",
    ],
    mockup: {
      headerTitle: "Resumen — Empresa QA Ficticia",
      headerSubtitle: "Tablero operativo de dotación, contratos y SST",
      badges: ["Esta entidad", "Vista general"],
      kpis: [
        { label: "Trabajadores activos", value: "10", color: "default" },
        { label: "Plazas autorizadas", value: "34", color: "default" },
        { label: "Puestos ocupados", value: "10", color: "success" },
        { label: "Vacantes", value: "24", color: "warning" },
      ],
      actionButtons: ["Gestionar en ficha", "Ir a Capacitación"],
      notes: "Vista de consulta principal de la entidad.",
    },
  },

  // --- VISTA 04: PLANTILLA ORGÁNICA ---
  {
    id: "entity-staffing",
    category: "operativa",
    title: "Plantilla Orgánica y Puestos",
    subtitle: "Capacidad autorizada, trabajadores asignados y vacantes por área (Anexo 14B)",
    route: "/staffing",
    realImagePath: "/assets/aistudio/ref_plantilla_clean.png",
    rolesAllowed: ["Administrador de Entidad", "Jefe de RRHH", "Especialista en Organización"],
    permissionsRequired: ["staffing.view", "staffing.manage"],
    purpose: "Visualizar la plantilla orgánica completa, consultar vacantes y exportar el Anexo 14B.",
    description: "Agrupa los puestos por área organizativa y muestra fila por fila cada plaza ocupada o marcada como «VACANTE», además del bloque inferior «Pendientes de vinculación» tras la carga inicial.",
    keyElements: [
      { name: "Acciones de Cabecera", description: "Botones Exportar Anexo14B, Migrar trabajador y + Nuevo trabajador." },
      { name: "Tarjetas de Dotación", description: "Totales de Trabajadores activos, Plazas autorizadas, Ocupados y Vacantes." },
      { name: "Tabla por Área", description: "Columnas Cargo / Puesto, Categoría ocupacional, Trabajador, Sexo, Carnet de identidad, Nivel de preparación, Grupo Escala y Salario." },
    ],
    workflows: [
      {
        title: "Exportación del Anexo 14B",
        steps: [
          "Entre a Plantilla en el menú lateral de la entidad.",
          "Aplique filtros si desea acotar por área o estado.",
          "Pulse Exportar Anexo14B en la esquina superior derecha.",
        ],
      },
    ],
    businessRules: [
      "Cada plaza libre aparece explícitamente como «VACANTE» hasta que se cubre desde Contratación o se vincula desde Pendientes de vinculación.",
    ],
    mockup: {
      headerTitle: "Plantilla",
      headerSubtitle: "Área -> Cargo/Puesto -> capacidad autorizada, ocupación y vacantes",
      badges: ["Anexo 14B"],
      kpis: [
        { label: "Trabajadores activos", value: "10", color: "default" },
        { label: "Plazas autorizadas", value: "34", color: "default" },
        { label: "Ocupados", value: "10", color: "success" },
        { label: "Vacantes", value: "24", color: "warning" },
      ],
      actionButtons: ["Exportar Anexo14B", "Migrar trabajador", "+ Nuevo trabajador"],
      notes: "Vista operativa de plantilla orgánica.",
    },
  },

  // --- VISTA 05: PADRÓN DE TRABAJADORES ---
  {
    id: "entity-workers",
    category: "operativa",
    title: "Padrón de Trabajadores",
    subtitle: "Directorio de personas pertenecientes a la entidad y estado de su expediente",
    route: "/workers",
    realImagePath: "/assets/aistudio/ref_trabajadores_clean.png",
    rolesAllowed: ["Jefe de RRHH", "Analista de Personal", "Supervisor de Entidad"],
    permissionsRequired: ["workers.view", "workers.manage"],
    purpose: "Consultar la lista de trabajadores de la entidad, abrir sus expedientes y completar fichas pendientes.",
    description: "Muestra el directorio de trabajadores activos con su código TRB, carné de identidad, teléfono, estado de vinculación a plantilla y avisos de «Ficha completa» o «Ficha incompleta».",
    keyElements: [
      { name: "Buscador y Filtros", description: "Búsqueda rápida por nombre, carné de identidad o código TRB y botón Añadir filtro." },
      { name: "Etiquetas de Estado", description: "Distintivos «Vinculado a plantilla» / «Pendiente» y «Ficha completa» / «Ficha incompleta»." },
    ],
    workflows: [
      {
        title: "Completar una ficha pendiente",
        steps: [
          "Busque al trabajador o filtre por fichas incompletas.",
          "Pulse sobre la tarjeta del trabajador para abrir su expediente.",
          "Complete los campos faltantes y guarde los cambios.",
        ],
      },
    ],
    businessRules: [
      "El carné de identidad identifica de manera única a la persona dentro del sistema.",
    ],
    mockup: {
      headerTitle: "Trabajadores",
      headerSubtitle: "Directorio de personas que pertenecen a esta entidad",
      badges: ["10 de 10 trabajadores"],
      tableColumns: ["Trabajador", "Código", "CI", "Estado"],
      tableRows: [
        { "Trabajador": "Ana Prueba Ficticia", "Código": "TRB-000104", "CI": "95031512345", "Estado": "Ficha incompleta (1)" },
        { "Trabajador": "Carlos Prueba Ficticio", "Código": "TRB-000105", "CI": "92081012345", "Estado": "Ficha completa" },
      ],
      actionButtons: ["Añadir filtro"],
      notes: "Directorio de trabajadores con datos ficticios de ejemplo.",
    },
  },

  // --- VISTA 06: CONTRATACIÓN Y ALTAS ---
  {
    id: "entity-hiring",
    category: "operativa",
    title: "Contratación y Cobertura de Vacantes",
    subtitle: "Cobertura de puestos vacantes e incorporación formal de trabajadores",
    route: "/hiring",
    realImagePath: "/assets/aistudio/49_contratacion_e76f312c.jpg",
    rolesAllowed: ["Jefe de RRHH", "Responsable de Contratación"],
    permissionsRequired: ["hiring.view", "hiring.manage", "workers.manage"],
    purpose: "Controlar puestos con plazas vacantes, consultar sus ocupantes y formalizar altas laborales.",
    description: "Presenta el conteo de puestos con vacantes, vacantes totales y puestos cubiertos. Permite abrir el asistente «Cubrir puesto» para contratar candidatos disponibles o reincorporar antiguos trabajadores.",
    keyElements: [
      { name: "Tarjetas Resumen", description: "Contadores de Puestos con vacantes, Vacantes totales y Puestos cubiertos." },
      { name: "Tarjetas de Puesto", description: "Muestran estado (SIN OCUPAR, CON VACANTES o CUBIERTO), área, cargo, grupo, salario en CUP, ocupación y acción Cubrir puesto." },
    ],
    workflows: [
      {
        title: "Cubrir una plaza vacante",
        steps: [
          "Localice el puesto con vacantes en el listado.",
          "Pulse Cubrir puesto.",
          "Elija al candidato, sus funciones y condiciones contractuales.",
          "Verifique «Preparación contractual» en verde y confirme.",
        ],
      },
    ],
    businessRules: [
      "Solo los puestos con vacantes disponibles permiten iniciar una nueva contratación.",
    ],
    mockup: {
      headerTitle: "Contratación",
      headerSubtitle: "Cubra las vacantes de la plantilla autorizada",
      badges: ["3 Puestos con vacantes", "5 Vacantes totales"],
      actionButtons: ["+ Cubrir puesto", "Ver ocupantes"],
      notes: "Módulo de contratación de la entidad.",
    },
  },

  // --- VISTA 07: VENCIMIENTO DE CONTRATOS ---
  {
    id: "entity-contracts-alerts",
    category: "operativa",
    title: "Vencimientos de Contratos y Alertas",
    subtitle: "Seguimiento de contratos por tiempo determinado próximos a vencer o vencidos",
    route: "/contracts/alerts",
    realImagePath: "/assets/aistudio/ref_vencimientos_clean.png",
    rolesAllowed: ["Gerente de RRHH", "Jefe de Personal", "Asesor Jurídico"],
    permissionsRequired: ["contract_alerts.view", "workers.manage"],
    purpose: "Anticipar el término de contratos por tiempo determinado para gestionar prórrogas, cambios o bajas a tiempo.",
    description: "Clasifica automáticamente los contratos según los días restantes: Vencidos, Vence hoy, Próximos 7 días, 8–15 días, 16–30 días y Más de 30 días.",
    keyElements: [
      { name: "Semáforos de Vencimiento", description: "Tarjetas clicables para filtrar rápidamente por urgencia." },
      { name: "Filtros y Tabla", description: "Búsqueda por nombre o CI, filtros por área/cargo/puesto y fechas de inicio y fin." },
    ],
    workflows: [
      {
        title: "Revisión semanal de vencimientos",
        steps: [
          "Pulse sobre «Vencidos», «Vence hoy» o «8–15 días».",
          "Identifique al trabajador y la fecha de finalización de su contrato.",
          "Gestione la prórroga o anexo desde el expediente correspondiente.",
        ],
      },
    ],
    businessRules: [
      "Los contratos vencidos se muestran siempre al inicio del listado.",
    ],
    mockup: {
      headerTitle: "Vencimientos de contratos",
      headerSubtitle: "Contratos por tiempo determinado que requieren seguimiento",
      badges: ["2 Requieren atención", "1 Vence hoy"],
      tableColumns: ["Trabajador", "CI", "Puesto", "Inicio", "Fin"],
      tableRows: [
        { "Trabajador": "Ana Prueba Ficticia", "CI": "95031512345", "Puesto": "Almacenero", "Inicio": "05/10/2026", "Fin": "30/10/2026" },
      ],
      actionButtons: ["Actualizar", "Limpiar filtros"],
      notes: "Vista de consulta de vencimientos.",
    },
  },

  // --- VISTA 08: PRENÓMINA ---
  {
    id: "entity-payroll-preparation",
    category: "operativa",
    title: "Prenómina y Preparación Mensual del Pago",
    subtitle: "Gestión de períodos mensuales, incidencias, CLA, antigüedad y cierre del período",
    route: "/payroll-preparation",
    realImagePath: "/assets/aistudio/Captura_de_pantalla_2026-10-30_a_las_4.15.16_p._m._6d682220.png",
    rolesAllowed: ["Analista de Nómina", "Jefe de RRHH", "Contador"],
    permissionsRequired: ["prenomina.view", "prenomina.manage"],
    purpose: "Abrir períodos mensuales de prenómina, revisar conceptos salariales e incidencias y cerrar el período contable.",
    description: "Disponible cuando el plan de la entidad incluye Paquete 2 — Prenómina. Integra salario escala, CLA, antigüedad, categoría académica, feriados, vacaciones y certificados médicos.",
    keyElements: [
      { name: "Panel Período", description: "Selectores de Mes y Año junto al botón Abrir / Crear prenómina." },
      { name: "Períodos anteriores", description: "Tabla con estado (Borrador o Cerrado), total en CUP, fecha de cierre y botón Abrir." },
    ],
    workflows: [
      {
        title: "Apertura y revisión del período mensual",
        steps: [
          "Seleccione Mes y Año en el panel Período y pulse Abrir / Crear prenómina.",
          "En la tabla inferior pulse Abrir para revisar el desglose por trabajador.",
          "Verifique días trabajados, feriados, CLA, antigüedad y pagos académicos.",
        ],
      },
      {
        title: "Cierre contable del período de prenómina",
        steps: [
          "Compruebe que ausencias, vacaciones y certificados médicos del mes ya están registrados.",
          "Valide el total calculado por cada trabajador en el borrador.",
          "Ejecute el cierre contable del período para fijar los importes definitivos.",
        ],
      },
    ],
    businessRules: [
      "Una vez cerrado un período, sus importes quedan congelados para respaldo de auditoría y pago.",
    ],
    mockup: {
      headerTitle: "Prenómina",
      headerSubtitle: "Preparación mensual del pago",
      badges: ["Paquete 2 — Prenómina"],
      tableColumns: ["Mes", "Año", "Estado", "Total CUP"],
      tableRows: [
        { "Mes": "Noviembre", "Año": "2026", "Estado": "Borrador", "Total CUP": "0.00" },
        { "Mes": "Octubre", "Año": "2026", "Estado": "Borrador", "Total CUP": "12,068.68" },
      ],
      actionButtons: ["Abrir / Crear prenómina", "Abrir"],
      notes: "Vista de prenómina mensual.",
    },
  },

  // --- VISTA 09: SST ---
  {
    id: "entity-sst",
    category: "sst_bienestar",
    title: "Seguridad y Salud en el Trabajo (SST)",
    subtitle: "Prevención de riesgos laborales, capacitaciones por cargo, EPP, chequeos médicos e incidentes",
    route: "/sst",
    realImagePath: "/assets/aistudio/ref_sst_clean.png",
    rolesAllowed: ["Jefe de SST", "Especialista en SST", "Supervisor de Seguridad"],
    permissionsRequired: ["sst.view", "sst.manage"],
    purpose: "Controlar capacitaciones de SST por cargo, matriz de riesgos laborales, entrega de EPP, chequeos médicos e incidentes.",
    description: "Disponible cuando el plan incluye Paquete 3 — Capacitación y SST. Destaca avisos pendientes por nuevas contrataciones o cambios de cargo y organiza el trabajo en 4 pestañas.",
    keyElements: [
      { name: "Avisos de SST pendientes", description: "Alerta directa por trabajadores que requieren instrucción, entrega de EPP o chequeo médico." },
      { name: "Cuatro pestañas operativas", description: "Capacitaciones por Cargo; Riesgos, Matriz y Plan de Prevención; EPP e Inspecciones; y Accidentes, Salud Ocupacional y Comité." },
    ],
    workflows: [
      {
        title: "Atención de aviso de SST por nueva contratación",
        steps: [
          "Revise el recuadro superior «Avisos de SST pendientes» y localice al trabajador (ej. Ana Prueba Ficticia).",
          "Pulse Gestionar en ficha para registrar su inducción y entrega de EPP.",
        ],
      },
      {
        title: "Evaluación de Riesgos, Chequeos Médicos e investigación de incidentes",
        steps: [
          "Use la pestaña de Riesgos y Matriz para documentar peligros y medidas preventivas.",
          "Controle las entregas de EPP e inspecciones en la pestaña 3.",
          "Programe chequeos médicos preempleo y periódicos o registre investigaciones de incidentes en la pestaña 4.",
        ],
      },
    ],
    businessRules: [
      "Cada contratación o cambio de cargo genera automáticamente un aviso de SST hasta completar su gestión.",
    ],
    mockup: {
      headerTitle: "Seguridad y Salud en el Trabajo (SST)",
      headerSubtitle: "Prevención de riesgos, capacitaciones, EPP y salud ocupacional",
      badges: ["Paquete 3 — Capacitación y SST"],
      kpis: [
        { label: "Trabajadores al día", value: "0 / 10", color: "warning" },
        { label: "Sesiones SST", value: "0", color: "default" },
        { label: "Entregas EPP", value: "0", color: "default" },
      ],
      actionButtons: ["Gestionar en ficha"],
      notes: "Vista operativa de SST con datos ficticios.",
    },
  },

  // --- VISTA 10: LICENCIAS Y CERTIFICADOS MÉDICOS ---
  {
    id: "entity-medical-certificates",
    category: "sst_bienestar",
    title: "Licencias y Certificados Médicos",
    subtitle: "Registro de certificados médicos, días de descanso y documento de respaldo",
    route: "/medical-certificates",
    realImagePath: "/assets/aistudio/ref_licencias_clean.png",
    rolesAllowed: ["Jefe de RRHH", "Analista de Nómina", "Médico Ocupacional"],
    permissionsRequired: ["medical_certificates.view", "medical_certificates.manage"],
    purpose: "Registrar los certificados médicos de cada trabajador y reflejar sus días de descanso en el historial y la prenómina.",
    description: "Registra cada certificado como un evento individual por trabajador con fecha de salida, reincorporación, conteo automático de días y archivo adjunto.",
    keyElements: [
      { name: "Acciones y Filtros", description: "Botones Actualizar y Registrar certificado, selector de Año y buscador por nombre o CI." },
      { name: "Tabla anual de certificados", description: "Muestra Trabajador, CI, Área, Salida, Reincorporación, Días y enlace al Documento adjunto." },
    ],
    workflows: [
      {
        title: "Registrar un certificado médico",
        steps: [
          "Pulse Registrar certificado en la parte superior derecha.",
          "Seleccione al trabajador e indique fecha de salida y de reincorporación.",
          "Adjunte el archivo digitalizado del certificado y guarde.",
        ],
      },
    ],
    businessRules: [
      "Cada certificado médico registrado descuenta y calcula automáticamente lo que corresponda en la prenómina del mes.",
    ],
    mockup: {
      headerTitle: "Licencias / Certificados Médicos",
      headerSubtitle: "Historial de eventos y descansos médicos",
      badges: ["Año 2026"],
      tableColumns: ["Trabajador", "CI", "Área", "Salida", "Reincorporación", "Días"],
      tableRows: [
        { "Trabajador": "Ana Prueba Ficticia", "CI": "95031512345", "Área": "Dirección", "Salida": "09/10/2026", "Reincorporación": "23/10/2026", "Días": "15" },
      ],
      actionButtons: ["Actualizar", "Registrar certificado"],
      notes: "Vista de licencias y certificados médicos.",
    },
  },
]

export const ROLES_MATRIX = [
  {
    roleName: "Administrador de Plataforma (Global)",
    tier: "Global",
    description: "Crea clientes y entidades, asigna planes iniciales, gestiona la escala presupuestada global y audita el historial general.",
    permissions: ["Clientes", "Planes por entidad", "Escala salarial presupuestada", "Historial global"],
  },
  {
    roleName: "Administrador de Entidad",
    tier: "Entidad",
    description: "Rol del sistema protegido en cada entidad con Cuenta SiteCorp. Tiene acceso total a la configuración y operación de esa entidad.",
    permissions: ["Todos los permisos internos de la entidad"],
  },
  {
    roleName: "Perfiles personalizados (ej. RRHH, Nómina, SST)",
    tier: "Entidad",
    description: "Roles creados a medida dentro de Ajustes > Roles y permisos según las tareas asignadas a cada usuario.",
    permissions: ["Permisos específicos elegidos al crear o editar el rol"],
  },
]

export const GLOSSARY_TERMS = [
  {
    term: "Cuenta SiteCorp",
    definition: "Marca que habilita a una entidad del cliente para tener su propio espacio de trabajo en SiteCorp, con plan, usuarios, estructura y trabajadores propios.",
  },
  {
    term: "Régimen Presupuestado y Empresarial",
    definition: "El régimen Presupuestado aplica la escala salarial global única de SiteCorp; el régimen Empresarial permite configurar una escala propia en la entidad.",
  },
  {
    term: "Paquetes comerciales (Plan)",
    definition: "Paquete 1 — Básico siempre está activo; Paquete 2 — Prenómina y Paquete 3 — Capacitación y SST se habilitan opcionalmente por cada entidad.",
  },
  {
    term: "CLA (Condiciones Laborales Anormales)",
    definition: "Pagos adicionales en CUP configurados a nivel de cargo (Pago diurno por hora o Pago nocturno por tramos horarios).",
  },
  {
    term: "Plantillas documentales y marcadores",
    definition: "Modelos Word (.doc/.docx) y Excel (.xlsx) donde los datos variables se sustituyen por marcadores del catálogo ({{c.nom}}, {{a.nom}}, {{s.nom}}, {{r.nom}}, {{m.nom}}, etc.).",
  },
  {
    term: "Representantes autorizados",
    definition: "Cargos de la entidad con facultad para firmar contratos (máximo 2 activos). La aplicación selecciona automáticamente quién estaba vigente en la fecha de firma.",
  },
  {
    term: "Chequeos Médicos Preempleo y Periódicos",
    definition: "Evaluaciones médicas preventivas exigidas por la normativa laboral para comprobar la aptitud del trabajador respecto a su puesto.",
  },
  {
    term: "Matriz de Riesgos Laborales",
    definition: "Herramienta del módulo SST para identificar peligros por área o puesto y dar seguimiento a medidas preventivas.",
  },
]
