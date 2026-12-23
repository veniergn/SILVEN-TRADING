# Política Financiera de Comisiones y Protección High-Water Mark (HWM)

**Entidad:** SILVEN TRADING — Capital con visión  
**Estado:** Implementada en el motor contable (`server/accounting.ts`) — **Pendiente de aprobación formal de Administración**

---

## 1. Principios Generales

1. **Moneda de visualización y contabilidad:** Todos los saldos, aportes, retiros, resultados y comisiones se expresan en **Pesos Argentinos (ARS)**, con equivalencia informativa en **USDT/USDC** según el tipo de cambio vigente.
2. **Distribución proporcional por cuotapartes (NAV):**
   - Cada aporte o ingreso de un nuevo inversor emite cuotapartes al Valor Cuotaparte (`NAV = Patrimonio Neto de Inversores / Total de Cuotapartes`) vigente en ese instante.
   - Los aportes y retiros actualizan las participaciones efectivas **hacia adelante**, sin alterar retroactivamente ganancias ni pérdidas ya registradas.
3. **Separación por categoría:**
   - **Socios fundadores:** 0% de comisión de gestión.
   - **Inversores externos (nuevos inversores):** 60% de comisión de gestión para SILVEN TRADING sobre la **ganancia neta elegible** al cierre mensual (40% neto para el inversor), salvo acuerdo individual auditable registrado en el panel de Administración.
4. **Exclusiones estrictas:**
   - **0% de comisión sobre pérdidas.**
   - **0% de comisión sobre el capital aportado.**

---

## 2. Mecanismo de Protección contra Doble Cobro (High-Water Mark — HWM)

Para garantizar que nunca se cobren comisiones sobre ganancias destinadas a **recuperar pérdidas anteriores**, cada cuenta mantiene una **Marca de Agua Alta (`high_water_mark_ars`)**:

### Regla matemática vigente

Al calcular la comisión estimada (resultados provisionales) y al ejecutar el **Cierre Mensual Definitivo**:

1. Se calcula el saldo previo a comisión:
   $$\text{Saldo Pre-Comisión} = \text{Saldo Finalizado} + \text{Ganancia Bruta del Período}$$
2. Se determina únicamente el excedente por encima del máximo histórico reconocido (`HWM`):
   $$\text{Ganancia Elegible} = \max\left(0,\; \min\left(\text{Ganancia Bruta},\; \text{Saldo Pre-Comisión} - \text{HWM}\right)\right)$$
3. Se aplica la tasa de comisión únicamente sobre esa ganancia elegible:
   $$\text{Comisión SILVEN} = \text{Ganancia Elegible} \times \frac{\text{Tasa \%}}{100}$$
4. Al consolidar el cierre mensual definitivo, la nueva Marca de Agua Alta se actualiza solo si el saldo neto final supera la marca anterior:
   $$\text{HWM}_{\text{nuevo}} = \max(\text{HWM}_{\text{anterior}},\; \text{Saldo Neto Final})$$

### Ajuste de HWM ante aportes y retiros

- **Nuevo aporte (+A):** `HWM_nuevo = HWM_anterior + A` (el capital aportado nunca genera comisión).
- **Retiro parcial (-R):** `HWM_nuevo = HWM_anterior × ((Saldo Actual - R) / Saldo Actual)` (reducción proporcional para evitar distorsiones).

---

## 3. Ejemplo Numérico Verificado

Supongamos un inversor externo con comisión del **60%**:

| Etapa | Evento | Saldo previo | Ganancia / Pérdida bruta | HWM vigente | Ganancia elegible | Comisión SILVEN (60%) | Saldo final | Nuevo HWM |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 1 | Aporte inicial | $0 | — | $1.000.000 | $0 | $0 | $1.000.000 | $1.000.000 |
| 2 | Mes 1 (pérdida -10%) | $1.000.000 | -$100.000 | $1.000.000 | $0 | **$0** | $900.000 | $1.000.000 |
| 3 | Mes 2 (recuperación +$80.000) | $900.000 | +$80.000 | $1.000.000 | **$0** | **$0** | $980.000 | $1.000.000 |
| 4 | Mes 3 (ganancia +$120.000) | $980.000 | +$120.000 | $1.000.000 | **$100.000** | **$60.000** | $1.040.000 | $1.040.000 |

- En el **Mes 2**, toda la ganancia (+$80.000) recupera pérdidas previas → **comisión $0**.
- En el **Mes 3**, los primeros $20.000 recuperan el capital hasta el HWM ($1.000.000) sin comisión, y el 60% se cobra **solo sobre los $100.000 nuevos** por encima del HWM.

---

## 4. Aprobación Administrativa

- [ ] **Aprobada por Administración de SILVEN TRADING**
- Fecha de revisión: ____ / ____ / 202__
- Observaciones: _________________________________________________
