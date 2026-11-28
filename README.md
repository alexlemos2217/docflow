# DocFlow

Motor de procesamiento de facturas y conciliación bancaria para Uruguay basado en Next.js, PostgreSQL (Drizzle ORM) y Gemini Structured Outputs. Separa la extracción probabilística de documentos de las validaciones fiscales determinísticas y la revisión Human-in-the-Loop.

- **Producción (Vercel):** `[URL pendiente de despliegue]`

---

## El problema

Extraer texto de una factura con un LLM no alcanza para un flujo contable real por tres motivos concretos:

1. **Alucinaciones y errores silenciosos:** un modelo puede leer mal un dígito del RUT, invertir un subtotal con un IVA o completar campos que no existen en un recibo. Guardar la salida del modelo directo en base de datos introduce inconsistencias contables difíciles de rastrear.
2. **Documentos duplicados:** re-subir el mismo PDF o imagen genera registros duplicados y riesgo de doble pago si no hay idempotencia a nivel de contenido.
3. **Conciliación bancaria manual:** cruzar comprobantes contra extractos bancarios (especialmente cuando hay montos repetidos en fechas cercanas) requiere scoring transparente y aprobación explícita, no automatización ciega.

DocFlow resuelve esto dividiendo el pipeline en dos capas estrictas: **extracción probabilística** (Gemini con salida JSON tipada y presupuesto mínimo de thinking) seguida de **validación y matching determinísticos** en TypeScript puro (`src/domain/`), dejando cualquier discrepancia o ambigüedad en estado `needs_review` para corrección humana auditada.

---

## Flujo del sistema

```mermaid
flowchart LR
    A["PDF / Imagen (FormData)"] --> B["Hash SHA-256"]
    B -->|Ya existe| C["409 Conflict (Doc existente)"]
    B -->|Nuevo| D["Gemini (gemini-3.8-flash, timeout 30s)"]
    D --> E["Zod (ExtractedInvoiceSchema)"]
    E --> F["Reglas fiscales UY (RUT DGI + IVA)"]
    F --> G["Motor de conciliación vs bank_transactions"]
    G --> H{"¿Errores bloqueantes?"}
    H -->|Sí| I["needs_review"]
    H -->|No| J["pending"]
    I --> K["Revisión Human-in-the-Loop (PATCH /api/documents/[id])"]
    J --> K
    K --> L["reconciled (reviewedByHuman = true)"]
```

---

## Funcionalidades implementadas

- **Deduplicación por SHA-256 (`POST /api/documents/extract`):** calcula el hash del buffer recibido antes de llamar a Gemini. Si `documents.file_hash` ya existe, corta la ejecución y responde `409 Conflict` devolviendo el documento original.
- **Extracción estructurada (`src/lib/ai/gemini.ts`):** usa `@google/genai` con `gemini-3.8-flash` (configurable vía `GEMINI_MODEL`), `responseMimeType: "application/json"`, `responseSchema` alineado con Zod, `thinkingConfig` al mínimo (`MINIMAL` / `thinkingBudget: 0`) y timeout estricto de 30s (`AbortController` + `Promise.race`, devolviendo `504` si vence).
- **Tolerancia Human-in-the-Loop:** ante comprobantes incompletos (por ejemplo, recibos sin RUT ni número de factura), aplica valores por defecto seguros (`""` / `0`) en vez de fallar con `422`, delegando las alertas a `validators.ts` para que el documento quede en `needs_review`.
- **Validación fiscal uruguaya (`src/domain/validators.ts`):** verifica formato y dígito verificador módulo 11 de RUT DGI (12 dígitos), alícuotas estándar de IVA (`0%`, `10%`, `22%`), aritmética de IVA (`subtotal * taxRate`), consistencia de `subtotal + taxAmount = total`, suma de `line_items`, fecha ISO y campos con confianza menor al 75%.
- **Matching bancario determinístico (`src/domain/reconciler.ts`):** puntúa movimientos de `bank_transactions` por moneda, coincidencia de monto, cercanía de fecha y solapamiento de proveedor/número de factura, guardando candidatos sugeridos en `reconciliations`.
- **Interfaz Split-View Human-in-the-Loop (`src/components/`):** cola filtrable por estado, visor central (PDF/imagen real subida en sesión o hoja de comprobante con campos observados resaltados), panel derecho con formulario editable, confianza por campo, alertas inline, vista JSON estricta y selección de movimiento bancario vía `PATCH /api/documents/[id]`.
- **Observabilidad IA (`GET /api/telemetry` y vista Observabilidad IA):** registra por cada corrida modelo, latencia en ms, tokens de prompt/completion, costo estimado en USD y contador acumulado de campos corregidos por humanos (`human_corrections_count`).

---

## Stack, arquitectura y modelo de datos

### Stack
- **Framework:** Next.js `16.4.6` (App Router, Turbopack), React `19.3`, TypeScript `5`
- **Estilos e íconos:** Tailwind CSS `4.3`, `lucide-react`
- **Base de datos y ORM:** PostgreSQL `16` (Docker en local / Neon en producción), Drizzle ORM `0.45`, `pg`
- **IA y validación:** `@google/genai`, Zod
- **Testing:** Vitest `3.2`

### Estructura de carpetas
```text
src/
├── domain/                 # Lógica pura sin I/O ni DB (testeable en aislamiento)
│   ├── schemas.ts          # Contratos Zod (ExtractedInvoiceSchema, DocumentPatchSchema)
│   ├── validators.ts       # Reglas fiscales de Uruguay (RUT módulo 11, IVA, totales)
│   └── reconciler.ts       # Scoring determinístico contra movimientos bancarios
├── lib/ai/
│   ├── gemini.ts           # Cliente @google/genai, timeout 30s, cálculo de costo y telemetría
│   └── gemini.test.ts      # Tests unitarios con SDK mockeado
├── db/
│   ├── schema.ts           # Definición de tablas, enums y relaciones Drizzle
│   ├── index.ts            # Pool singleton de pg + instancia drizzle
│   └── seed.ts             # Seed idempotente con 3 facturas UY y 5 movimientos bancarios
├── app/api/
│   ├── documents/          # GET /api/documents, POST /api/documents/extract, PATCH /api/documents/[id]
│   ├── bank-transactions/  # GET /api/bank-transactions
│   └── telemetry/          # GET /api/telemetry
└── components/             # Interfaz Split-View, modal de carga y panel de observabilidad
```

**Por qué `src/domain/` está aislado:** las reglas fiscales, los esquemas Zod y el algoritmo de conciliación no importan Drizzle, `pg` ni `@google/genai`. Esto permite ejecutar tests unitarios rápidos y determinísticos sin levantar PostgreSQL ni consumir tokens de API, y reutilizar exactamente las mismas validaciones tanto al extraer (`POST`) como al corregir campos manualmente (`PATCH`).

### Modelo de datos (Drizzle ORM — `src/db/schema.ts`)

| Tabla | Propósito | Claves y restricciones principales |
| --- | --- | --- |
| `documents` | Comprobantes extraídos y su estado contable | `id` (uuid PK), `file_hash` (unique), `status` (`pending`, `needs_review`, `reconciled`, `rejected`), `confidence_json` (jsonb), `validation_issues_json` (jsonb) |
| `line_items` | Detalle de ítems por factura | `id` (uuid PK), `document_id` (FK a `documents.id`, `ON DELETE CASCADE`) |
| `bank_transactions` | Movimientos bancarios disponibles para cruce | `id` (uuid PK), `external_ref` (unique), `amount`, `currency`, `date` |
| `reconciliations` | Candidatos y conciliaciones aprobadas | `id` (uuid PK), `document_id` (FK), `bank_transaction_id` (FK), índice único `(document_id, bank_transaction_id)`, `match_score` (real), `reviewed_by_human` |
| `ai_telemetry` | Métricas de costo, latencia y corrección humana | `id` (uuid PK), `document_id` (FK), `model`, `latency_ms`, `prompt_tokens`, `completion_tokens`, `estimated_cost_usd`, `human_corrections_count` |

---

## Cómo correrlo en local

### Requisitos previos
- Node.js 20+
- Docker y Docker Compose
- Clave de API de Gemini (`GEMINI_API_KEY`)

### Pasos

1. **Instalar dependencias y configurar variables de entorno:**
   ```bash
   npm install
   cp .env.example .env.local
   ```
   Completar `GEMINI_API_KEY` en `.env.local`.

2. **Levantar PostgreSQL 16 en Docker:**
   ```bash
   docker compose up -d
   ```

3. **Aplicar el esquema de Drizzle y cargar datos de prueba (idempotente):**
   ```bash
   npm run db:push
   npm run db:seed
   ```

4. **Iniciar el servidor de desarrollo:**
   ```bash
   npm run dev
   ```
   Abrir `http://localhost:3000`.

5. **Correr tests unitarios (sin DB ni tokens reales):**
   ```bash
   npm test
   ```

---

## Capturas

### Revisión Split-View y Conciliación Bancaria
![Vista Split-View de DocFlow](./docs/split-view.png)

### Observabilidad IA (`ai_telemetry`)
![Vista de Observabilidad IA de DocFlow](./docs/observability.png)
