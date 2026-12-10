import * as React from "react"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog"
import { SiteCorpInput } from "@/shared/components/ui/sitecorp-input"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { X } from "lucide-react"

/**
 * Alta de grupo salarial.
 *
 * Sólo se solicitan los datos del grupo y su salario: número de secuencia
 * (asignado por el sistema) + importe + vigencia. La descripción dejó de formar
 * parte de la interfaz en ambos regímenes (PRESUPUESTADA y EMPRESARIAL); la
 * columna `salary_groups.description` se conserva en la base de datos para no
 * alterar históricos, pero nunca se inventa un valor nuevo.
 */
interface SalaryGroupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (salary: string, effectiveFrom: string) => Promise<void>
  isLoading?: boolean
  minAmount?: number
}

export const SalaryGroupDialog = ({
  open,
  onOpenChange,
  onSubmit,
  isLoading,
  minAmount,
}: SalaryGroupDialogProps) => {
  const [salary, setSalary] = React.useState("")
  const [effectiveFrom, setEffectiveFrom] = React.useState("")
  const [salaryError, setSalaryError] = React.useState("")
  const [dateError, setDateError] = React.useState("")

  const validateSalary = (value: string): string => {
    if (!value.trim()) return "El salario es obligatorio"
    const num = parseFloat(value)
    if (isNaN(num)) return "El salario debe ser un número válido"
    if (num <= 0) return "El salario debe ser mayor que 0"
    if (num > 100000) return "El salario no puede superar 100,000 CUP"
    if (minAmount && num < minAmount) {
      return `El salario no puede ser inferior al del grupo anterior (${minAmount.toLocaleString("es-CU", { minimumFractionDigits: 2 })} CUP)`
    }
    return ""
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isLoading) return

    const salaryErr = validateSalary(salary)
    if (salaryErr) {
      setSalaryError(salaryErr)
      return
    }
    setSalaryError("")

    if (!effectiveFrom.trim()) {
      setDateError("La fecha de vigencia es obligatoria")
      return
    }
    setDateError("")

    await onSubmit(salary.trim(), effectiveFrom)
    setSalary("")
    setEffectiveFrom("")
    setSalaryError("")
    setDateError("")
    onOpenChange(false)
  }

  const handleClose = () => {
    setSalary("")
    setEffectiveFrom("")
    setSalaryError("")
    setDateError("")
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg">
            Añadir grupo salarial
          </DialogTitle>
          <DialogDescription>
            Ingrese el salario y la vigencia del nuevo grupo salarial
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Salario *</label>
            <SiteCorpInput
              type="number"
              step="0.01"
              min="0.01"
              placeholder="Monto (mayor que 0)"
              value={salary}
              onChange={(e) => {
                setSalary(e.target.value)
                if (salaryError) setSalaryError("")
              }}
              onInput={(e) => {
                setSalary((e.target as HTMLInputElement).value)
                if (salaryError) setSalaryError("")
              }}
              disabled={isLoading}
              autoFocus
            />
            {salaryError && (
              <p className="text-xs text-sitecorp-danger">{salaryError}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Vigente desde *</label>
            <SiteCorpInput
              type="date"
              value={effectiveFrom}
              onChange={(e) => {
                setEffectiveFrom(e.target.value)
                if (dateError) setDateError("")
              }}
              onInput={(e) => {
                setEffectiveFrom((e.target as HTMLInputElement).value)
                if (dateError) setDateError("")
              }}
              disabled={isLoading}
              required
            />
            {dateError && (
              <p className="text-xs text-sitecorp-danger">{dateError}</p>
            )}
          </div>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <SiteCorpButton variant="outline" type="button" onClick={handleClose} disabled={isLoading}>
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton type="submit" disabled={isLoading}>
              {isLoading ? "Guardando..." : "Guardar"}
            </SiteCorpButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
