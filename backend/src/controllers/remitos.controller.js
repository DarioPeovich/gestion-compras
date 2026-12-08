import { randomUUID } from "node:crypto";
import {
  TIMEOUT_POST_WINDEV_MS,
  consultarOperacionWinDevLegacy as consultarOperacionWinDev,
  fetchConTimeout,
  leerJsonSeguro,
} from "../services/windevClient.js";
import {
  ERROR_OPERADOR_NO_IDENTIFICADO,
  nombreOperador,
  sesionIdentificaOperador,
} from "../utils/operadorRegistro.js";

const DESCRIP_ABREV_REMITO = "RtoCmp";

const campoEnteroPositivo = (value) =>
  Number.isInteger(Number(value)) && Number(value) > 0;

const obtenerWindevUrlEmpresarial = (windevApiUrl) => {
  if (typeof windevApiUrl !== "string" || windevApiUrl.trim() === "") {
    throw new Error("windevApiUrl empresarial no configurada");
  }

  let url;
  try {
    url = new URL(windevApiUrl);
  } catch {
    throw new Error("windevApiUrl empresarial no tiene un formato válido");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("windevApiUrl empresarial debe utilizar HTTP o HTTPS");
  }
  if (url.search || url.hash) {
    throw new Error("windevApiUrl empresarial no debe incluir query ni fragmento");
  }

  url.pathname = url.pathname.replace(/\/+$/, "");
  return url.toString().replace(/\/$/, "");
};

const eliminarRemitoSinStock = (db, remitoId) =>
  db.$transaction(async (tx) => {
    await tx.compras_remitos_detalle.deleteMany({
      where: { remito_id: remitoId },
    });
    await tx.compras_remitos.delete({ where: { id: remitoId } });
  });

export const registrarRemito = async (req, res, next) => {
  const db = req.prismaEmpresa;
  const {
    proveedor_id,
    punto_venta,
    numero_remito,
    fecha,
    deposito_id,
    sucursal_id,
    observaciones,
    actualizar_stock,
    items = [],
  } = req.body;
  const operacionId = actualizar_stock === true ? randomUUID() : null;

  if (!sesionIdentificaOperador(req.auth)) {
    return res
      .status(401)
      .json({ ok: false, error: ERROR_OPERADOR_NO_IDENTIFICADO });
  }

  if (actualizar_stock !== true) {
    return res.status(400).json({
      ok: false,
      error: "El remito debe actualizar stock",
    });
  }

  if (
    !campoEnteroPositivo(proveedor_id) ||
    !campoEnteroPositivo(punto_venta) ||
    !campoEnteroPositivo(numero_remito) ||
    !fecha ||
    !campoEnteroPositivo(deposito_id)
  ) {
    return res.status(400).json({
      ok: false,
      error:
        "Faltan campos obligatorios o son inválidos: proveedor_id, punto_venta, numero_remito, fecha, deposito_id",
    });
  }

  const fechaRemito = new Date(fecha);
  if (Number.isNaN(fechaRemito.getTime())) {
    return res
      .status(400)
      .json({ ok: false, error: "La fecha del remito es inválida" });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res
      .status(400)
      .json({ ok: false, error: "El remito debe contener al menos un ítem" });
  }

  const conceptoManual = items.find(
    (item) => Number(item.hfsql_articulos_id) <= 0
  );
  if (conceptoManual) {
    return res.status(400).json({
      ok: false,
      error:
        "Los remitos no permiten conceptos manuales; todos los ítems deben corresponder a artículos válidos",
    });
  }

  const itemInvalido = items.find(
    (item) =>
      !campoEnteroPositivo(item.hfsql_articulos_id) ||
      !(Number(item.cantidad) > 0) ||
      !String(item.articulo_codigo || "").trim() ||
      !String(item.articulo_descrip || "").trim()
  );
  if (itemInvalido) {
    return res.status(400).json({
      ok: false,
      error:
        "Cada ítem debe tener artículo, código, descripción y cantidad mayor a cero",
    });
  }

  try {
    const duplicado = await db.compras_remitos.findUnique({
      where: {
        proveedor_id_punto_venta_numero_remito: {
          proveedor_id: Number(proveedor_id),
          punto_venta: Number(punto_venta),
          numero_remito: Number(numero_remito),
        },
      },
      select: { id: true },
    });

    if (duplicado) {
      return res.status(409).json({
        ok: false,
        error:
          "Ya existe un remito con el mismo proveedor, punto de venta y número",
        remito_id: duplicado.id,
      });
    }

    const tipoRemito = await db.compras_comprobantes_tipo.findFirst({
      where: { descrip_abrev: DESCRIP_ABREV_REMITO },
    });
    if (!tipoRemito?.hfsql_comprobante_tipo_id) {
      return res.status(500).json({
        ok: false,
        error: "No se encontró la configuración WinDev del tipo Remito Compra",
      });
    }

    const remito = await db.$transaction(async (tx) => {
      const cabecera = await tx.compras_remitos.create({
        data: {
          operacion_id: operacionId,
          proveedor_id: Number(proveedor_id),
          punto_venta: Number(punto_venta),
          numero_remito: Number(numero_remito),
          fecha: fechaRemito,
          deposito_id: Number(deposito_id),
          estado: "CONFIRMADO",
          stock_actualizado: false,
          observaciones: observaciones || null,
          usuario_id: req.auth.windevUserId,
          creado_por_usuario_id: req.auth.usuarioId,
        },
      });

      await tx.compras_remitos_detalle.createMany({
        data: items.map((item) => ({
          remito_id: cabecera.id,
          hfsql_articulos_id: Number(item.hfsql_articulos_id),
          articulo_codigo: String(item.articulo_codigo).trim(),
          articulo_descrip: String(item.articulo_descrip).trim(),
          cantidad: Number(item.cantidad),
          precio_costo:
            item.precio_costo == null ? null : Number(item.precio_costo),
        })),
      });

      return cabecera;
    });

    if (actualizar_stock === true) {
      let windevUrl;

      try {
        windevUrl = obtenerWindevUrlEmpresarial(
          req.contextoEmpresa.windevApiUrl
        );
      } catch {
        await eliminarRemitoSinStock(db, remito.id);
        return res.status(503).json({
          ok: false,
          error:
            "No se pudo actualizar el stock: la API WinDev no está configurada",
        });
      }

      try {
        let confirmacion;

        try {
          const respuestaStock = await fetchConTimeout(
            `${windevUrl}/apicompras/stock/actualizar`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                operacionID: operacionId,
                tipoOperacion: "ACTUALIZAR_STOCK",
                tipoEntidad: "REMITO",
                entidadID: remito.id,
                comprobanteTipoId: tipoRemito.hfsql_comprobante_tipo_id,
                depositoId: Number(deposito_id),
                factor: tipoRemito.factor,
                usuarioId: req.auth.windevUserId,
                usuarioNombre: nombreOperador(req.auth),
                observaciones:
                  observaciones ||
                  `${DESCRIP_ABREV_REMITO} ${String(punto_venta).padStart(
                    4,
                    "0"
                  )}-${String(numero_remito).padStart(8, "0")}`,
                puntoVenta: Number(punto_venta),
                nroComprobante: Number(numero_remito),
                items: items.map((item) => ({
                  articulosID: Number(item.hfsql_articulos_id),
                  cantidad: Number(item.cantidad),
                  descripcion: String(item.articulo_descrip),
                  precioCosto:
                    item.precio_costo == null
                      ? null
                      : Number(item.precio_costo),
                })),
              }),
            },
            TIMEOUT_POST_WINDEV_MS
          );
          const resultadoPost = await leerJsonSeguro(respuestaStock);

          if (
            respuestaStock.ok &&
            resultadoPost.ok === true &&
            resultadoPost.estado === "APLICADA"
          ) {
            confirmacion = { aplicada: true, resultado: resultadoPost };
          } else if (resultadoPost.estado === "ERROR") {
            confirmacion = {
              aplicada: false,
              definitiva: true,
              error:
                resultadoPost.error ||
                resultadoPost.mensajeError ||
                "WinDev informó un error al actualizar el stock",
              resultado: resultadoPost,
            };
          } else {
            confirmacion = await consultarOperacionWinDev(
              windevUrl,
              operacionId
            );
          }
        } catch {
          confirmacion = await consultarOperacionWinDev(
            windevUrl,
            operacionId
          );
        }

        if (!confirmacion.aplicada) {
          await eliminarRemitoSinStock(db, remito.id);

          if (confirmacion.definitiva) {
            return res.status(502).json({
              ok: false,
              error: "WinDev rechazó la actualización de stock",
              detalle: confirmacion.error,
              operacionID: operacionId,
            });
          }

          return res.status(502).json({
            ok: false,
            error: `No se pudo confirmar la actualización de stock en WinDev: ${confirmacion.error}`,
          });
        }
      } catch (error) {
        await eliminarRemitoSinStock(db, remito.id);
        return res.status(502).json({
          ok: false,
          error: `No se pudo actualizar el stock en WinDev: ${error.message}`,
        });
      }

      await db.compras_remitos.update({
        where: { id: remito.id },
        data: { stock_actualizado: true },
      });
    }

    res.status(201).json({
      ok: true,
      data: {
        id: remito.id,
        proveedor_id: remito.proveedor_id,
        punto_venta: remito.punto_venta,
        numero_remito: remito.numero_remito,
        estado: remito.estado,
        stock_actualizado: actualizar_stock === true,
      },
    });
  } catch (error) {
    if (error.code === "P2002") {
      return res.status(409).json({
        ok: false,
        error:
          "Ya existe un remito con el mismo proveedor, punto de venta y número",
      });
    }
    next(error);
  }
};
