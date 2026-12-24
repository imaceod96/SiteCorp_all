import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog"
import { Button as SiteCorpButton } from "@/shared/components/ui/sitecorp-button"
import { SiteCorpAlert } from "@/shared/components/ui/sitecorp-alert"
import { ROTATIVO_SCHEDULE_ENABLED } from "@/modules/organization-structure"
import { extractErrorMessage } from "@/utils/error-message"
import { showError, showSuccess } from "@/utils/toast"
import { updateAssignmentFirstShift } from "../../infrastructure/staffing.repository"
import { RotationFirstShiftFields } from "./RotationFirstShiftFields"
import {
  validateRotationFirstShiftDraft,
  type RotationFirstShiftValue,
  type RotationPositionMeta,
} from "./rotation-first-shift.utils"

interface EditAssignmentFirstShiftDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  assignmentId: string
  assignmentStartDate: string | null | undefined
  workerName: string
  position: RotationPositionMeta | null | undefined
  initialValue: RotationFirstShiftValue
  onSuccess: () => void | Promise<void>
}

/**
 * Diálogo para asignar o corregir la plaza y el primer turno de una asignación en un puesto
 * ROTATIVO (A9). Delega en la RPC `update_assignment_first_shift`, que registra auditoría
 * en `public.audit_events`.
 */
export const EditAssignmentFirstShiftDialog: React.FC<EditAssignmentFirstShiftDialogProps> = ({
  open,
  onOpenChange,
  assignmentId,
  assignmentStartDate,
  workerName,
  position,
  initialValue,
  onSuccess,
}) => {
  const [draft, setDraft] = React.useState<RotationFirstShiftValue>(initialValue)
  const [submitting, setSubmitting] = React.useState(false)
  const [formError, setFormError] = React.useState<string | null>(null)

  const hasExistingFirstShift = Boolean(initialValue.firstShiftDate)

  React.useEffect(() => {
    if (open) {
      setDraft(initialValue)
      setFormError(null)
    }
  }, [open, initialValue])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)

    if (!ROTATIVO_SCHEDULE_ENABLED) {
      setFormError(
        "La modalidad de turnos ROTATIVO está deshabilitada temporalmente. No es posible actualizar el primer turno."
      )
      return
    }

    const validation = validateRotationFirstShiftDraft(position, assignmentStartDate, draft)
    if (validation.error || !validation.plazaNumber || !validation.firstShiftDate || !validation.firstShiftTime) {
      setFormError(validation.error || "Completa la plaza, la fecha y la hora del primer turno.")
      return
    }

    setSubmitting(true)
    try {
      await updateAssignmentFirstShift({
        assignmentId,
        plazaNumber: validation.plazaNumber,
        firstShiftDate: validation.firstShiftDate,
        firstShiftTime: validation.firstShiftTime,
      })
      showSuccess(
        hasExistingFirstShift
          ? "Primer turno actualizado correctamente."
          : "Primer turno asignado correctamente."
      )
      onOpenChange(false)
      await onSuccess()
    } catch (err) {
      const msg = extractErrorMessage(err, "No se pudo guardar el primer turno.")
      setFormError(msg)
      showError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[580px]">
        <DialogHeader>
          <DialogTitle>
            {hasExistingFirstShift ? "Corregir primer turno" : "Asignar primer turno"}
          </DialogTitle>
          <DialogDescription>
            Ajusta la plaza y el primer turno rotativo de {workerName}.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {!ROTATIVO_SCHEDULE_ENABLED && (
            <SiteCorpAlert type="warning">
              La modalidad ROTATIVO está deshabilitada temporalmente y no permite cambios.
            </SiteCorpAlert>
          )}
          {formError && <SiteCorpAlert type="danger">{formError}</SiteCorpAlert>}

          <RotationFirstShiftFields
            position={position}
            assignmentStartDate={assignmentStartDate}
            value={draft}
            onChange={setDraft}
            disabled={submitting || !ROTATIVO_SCHEDULE_ENABLED}
            excludeAssignmentId={assignmentId}
            preserveInitialPlaza={Boolean(initialValue.plazaNumber)}
          />

          <DialogFooter>
            <SiteCorpButton
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancelar
            </SiteCorpButton>
            <SiteCorpButton
              type="submit"
              disabled={submitting || !ROTATIVO_SCHEDULE_ENABLED}
            >
              {submitting ? "Guardando…" : "Guardar"}
            </SiteCorpButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default EditAssignmentFirstShiftDialog
