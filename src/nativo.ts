import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Detalles para que la app instalada no se sienta como una página web.

// Al entrar a una pantalla se empieza desde arriba; al regresar, donde ibas. El contenido puede tardar en llegar:
// se intenta hasta que quepa esa posición, y se suelta en cuanto tocas la pantalla.
export function useDesplazamiento() {
  const { key, pathname } = useLocation();
  const tipo = useNavigationType();
  const guardadas = useRef(new Map<string, number>());
  const actual = useRef(key), ruta = useRef("");

  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const anotar = () => guardadas.current.set(actual.current, window.scrollY);
    window.addEventListener("scroll", anotar, { passive: true });
    return () => window.removeEventListener("scroll", anotar);
  }, []);

  useLayoutEffect(() => {
    actual.current = key;
    const otra = ruta.current !== pathname;
    ruta.current = pathname;
    const destino = tipo === "POP" ? guardadas.current.get(key) ?? 0 : 0;
    if (tipo !== "POP" && !otra) return; // mismo lugar con otros filtros: no se mueve
    window.scrollTo(0, destino);
    if (!destino) return;
    let cuadro = 0;
    const fin = performance.now() + 2000;
    const soltar = () => { cancelAnimationFrame(cuadro); window.removeEventListener("touchstart", soltar); window.removeEventListener("wheel", soltar); };
    const intentar = () => {
      window.scrollTo(0, destino);
      if (Math.abs(window.scrollY - destino) > 1 && performance.now() < fin) cuadro = requestAnimationFrame(intentar); else soltar();
    };
    cuadro = requestAnimationFrame(intentar);
    window.addEventListener("touchstart", soltar, { passive: true });
    window.addEventListener("wheel", soltar, { passive: true });
    return soltar;
  }, [key]);
}

// La barra de estado toma el color de lo que está hasta arriba: el campo del corte o el fondo de la pantalla.
export function useBarraDeEstado() {
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    const lienzo = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!meta || !lienzo) return;
    lienzo.canvas.width = lienzo.canvas.height = 1;
    const pintar = () => {
      const campo = document.querySelector(".app > .corte > .corte-pagar, .monto-campo, .acceso-marca");
      const colores = [campo, document.getElementById("root"), document.body].map((e) => e && getComputedStyle(e).backgroundColor);
      for (const c of colores) {
        if (!c) continue;
        // Se convierte a hexadecimal: no todos los navegadores aceptan aquí color(srgb …)
        lienzo.clearRect(0, 0, 1, 1); lienzo.fillStyle = c; lienzo.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = lienzo.getImageData(0, 0, 1, 1).data;
        if (a < 255) continue; // en computadora el campo y #root son transparentes: se usa el fondo de body
        const hex = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
        if (meta.getAttribute("content") !== hex) meta.setAttribute("content", hex);
        const raiz = document.documentElement;
        if (raiz.style.getPropertyValue("--arriba") === hex) return;
        raiz.style.setProperty("--arriba", hex);
        // iOS lee el color de la franja fija una sola vez, cuando aparece: para que vea el nuevo hay que poner otra
        const franja = document.querySelector(".barra-estado");
        franja?.replaceWith(franja.cloneNode());
        return;
      }
    };
    let pendiente = 0;
    const pedir = () => { cancelAnimationFrame(pendiente); pendiente = requestAnimationFrame(pintar); };
    // Cambia al abrir otra pantalla, al pagar todo (data-vacio, data-pagada) y al cambiar de paleta o de modo
    const ob = new MutationObserver(pedir);
    ob.observe(document.getElementById("root")!, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-vacio", "data-pagada", "data-devolucion"] });
    ob.observe(document.head, { childList: true, subtree: true, characterData: true });
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ["data-modo"] });
    const oscuro = matchMedia("(prefers-color-scheme: dark)");
    oscuro.addEventListener("change", pedir);
    window.addEventListener("resize", pedir);
    pedir();
    return () => { ob.disconnect(); cancelAnimationFrame(pendiente); oscuro.removeEventListener("change", pedir); window.removeEventListener("resize", pedir); };
  }, []);
}
