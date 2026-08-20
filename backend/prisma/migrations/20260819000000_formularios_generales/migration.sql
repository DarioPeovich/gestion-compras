BEGIN;

-- NDInt_Cmp (11) y NCInt_Cmp (12) sólo pueden convertirse automáticamente
-- cuando no existe más de un formulario por tipo y cualquier fila existente
-- pertenece al puesto histórico 1.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM public.compras_formularios
        WHERE comprobante_tipo_id IN (11, 12)
        GROUP BY comprobante_tipo_id
        HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION
            'No se pueden convertir los formularios internos: existe más de un formulario para el tipo 11 o 12';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM public.compras_formularios
        WHERE comprobante_tipo_id IN (11, 12)
          AND puesto_emision_id <> 1
    ) THEN
        RAISE EXCEPTION
            'No se pueden convertir los formularios internos: existe un puesto distinto del puesto histórico 1';
    END IF;
END
$$;

ALTER TABLE public.compras_formularios
    ALTER COLUMN puesto_emision_id DROP NOT NULL;

-- El UNIQUE compuesto existente continúa protegiendo las series por puesto.
-- Este índice garantiza una única serie general por tipo documental.
CREATE UNIQUE INDEX compras_formularios_tipo_general_uk
    ON public.compras_formularios (comprobante_tipo_id)
    WHERE puesto_emision_id IS NULL;

UPDATE public.compras_formularios
SET puesto_emision_id = NULL
WHERE comprobante_tipo_id IN (11, 12)
  AND puesto_emision_id = 1;

COMMIT;
