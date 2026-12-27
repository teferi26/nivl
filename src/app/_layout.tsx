// Idiomas antes que nada: el init de i18next es síncrono y `t()` tiene que
// valer desde el primer módulo que lo use (docs/i18n/PLAN-1010.md).
import { activarIdiomasInterfaz, t, useIdiomaInterfaz } from '@/i18n';
import { PlayfairDisplay_700Bold } from '@expo-google-fonts/playfair-display/700Bold';
import { Outfit_400Regular, Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold } from '@expo-google-fonts/outfit';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { HuecoTecladoAndroid } from '@/components/ui/HuecoTecladoAndroid';
import { EdadMinimaGuard, EdadMinimaProvider, useEdadMinima } from '@/components/EdadMinima';
import { HealthConsentGuard, HealthConsentProvider, useHealthConsent } from '@/components/ConsentimientoSalud';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AvisosWeb } from '@/components/web/AvisosWeb';
import { instalarEntradaWeb } from '@/components/web/entradaWeb';
import { ConFachada, FachadaAcceso, MIN_DOS_PANELES } from '@/components/web/FachadaAcceso';
import { NavSecundariaWeb } from '@/components/web/NavSecundariaWeb';
import { CelebracionProvider } from '@/components/celebracion/CelebracionProvider';
import { huecoContenido, navDeVentana, segmentoConNavLateral } from '@/design/responsive';
import { TopeAncho } from '@/design/useSizeClass';
import { sincronizarIdioma } from '@/i18n/sincronizar';
import { arrancarAnalitica } from '@/lib/analitica';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useFlags } from '@/lib/flags';
import { arrancarBuzon } from '@/lib/medicion/buzon';
import { gpsDescartar } from '@/lib/medicion/saludNativa';
import { identificarEnTienda } from '@/lib/pro';
import { fijarAlmacenEntrenos } from '@/lib/medicion/almacen';
import { registrarDispositivo } from '@/lib/push';
import { guardarEntrenoMedido, listarEntrenosRecientes } from '@/lib/resistencia';
import { destinoPortal, SITIO_CREADORES } from '@/lib/sitio';
import { GALERIA } from '@/lib/galeria';
import { colors } from '@/lib/theme';
import { useNotificationRouting } from '@/lib/useNotificationRouting';
import { sincronizarZona } from '@/lib/zona';
import { ModoProvider } from '@/modos';
import { publicarPermisoSalud } from '@/watch/puente';

SplashScreen.preventAutoHideAsync().catch(() => {});

// En la web, las pantallas de acceso (login, auth/*, c/*, onboarding) son una
// columna de móvil centrada de 560: a 1440 px el formulario se estiraba de lado
// a lado. Solo en web; en nativo no se añade ninguna vista. Los `Modal` de
// react-native-web son portales a `body` y quedan fuera de esta columna.
// El portal de creadores (SITIO_CREADORES) va entero en la columna, como antes.
// El resto (pestañas y pantallas de la pila con sesión) no se acota: el raíl,
// la barra lateral y `Screen` ya colocan el contenido según la clase de tamaño
// (máx. 720 en expanded). El tope llega a `useSizeClass` por `TopeAncho` para
// que lo de dentro se mida a 560. El árbol es siempre el mismo (solo cambian el
// estilo y el valor): si cambiara al entrar o salir de una pantalla acotada, el
// Stack se volvería a montar y se perdería el historial.
//
// La galería del kit (/kit, solo en desarrollo) tampoco se acota: tiene que
// poder verse a 744, 1024 y 1440 para verificar el sistema.
const SEGMENTOS_ACOTADOS = new Set(['login', 'auth', 'c', 'onboarding']);
// En escritorio, entrar y los enlaces del correo llevan a la izquierda la
// fachada (FachadaAcceso) y la columna a la derecha. La fachada ocupa una
// ranura fija ANTES del Stack (null cuando no toca): el Stack no cambia de
// sitio en el árbol y no se remonta. No en el portal de creadores.
const SEGMENTOS_FACHADA = new Set(['login', 'auth']);

// Con sesión, las pantallas de la pila llevan también la barra lateral o el raíl
// de las pestañas (NavSecundariaWeb), en otra ranura fija: `conNavegacion` lo
// dice quien sabe si hay sesión. Las pestañas y los mundos pintan la suya.
function ColumnaWeb({ conNavegacion = false, children }: { conNavegacion?: boolean; children: ReactNode }) {
  const seg = useSegments();
  const { width } = useWindowDimensions();
  const acotada = SITIO_CREADORES || SEGMENTOS_ACOTADOS.has(seg[0] ?? '');
  if (Platform.OS !== 'web') return <>{children}</>;
  const fachada = !SITIO_CREADORES && width >= MIN_DOS_PANELES && SEGMENTOS_FACHADA.has(seg[0] ?? '');
  const nav = navDeVentana(width);
  const navLateral = conNavegacion && nav !== 'tabs' && segmentoConNavLateral(seg[0]) ? nav : null;
  const tope = navLateral ? huecoContenido(width).ancho : acotada ? ANCHO_COLUMNA_WEB : null;
  return (
    <View style={[webStyles.fuera, (fachada || navLateral) && webStyles.fueraFila]}>
      {fachada ? <FachadaAcceso /> : null}
      {navLateral ? <NavSecundariaWeb nav={navLateral} /> : null}
      <View style={[webStyles.dentro, !acotada && webStyles.ancho, fachada && webStyles.dentroFachada]}>
        <ConFachada.Provider value={fachada}>
          <TopeAncho.Provider value={tope}>{children}</TopeAncho.Provider>
        </ConFachada.Provider>
      </View>
      {/* Los avisos que en el móvil serían notificaciones (fin de un bloque de FOCUS). */}
      {SITIO_CREADORES ? null : <AvisosWeb />}
    </View>
  );
}

const ANCHO_COLUMNA_WEB = 560;

const webStyles = StyleSheet.create({
  fuera: { flex: 1, alignItems: 'center', backgroundColor: colors.bg },
  fueraFila: { flexDirection: 'row', alignItems: 'stretch' },
  dentro: { flex: 1, width: '100%', minWidth: 0, maxWidth: ANCHO_COLUMNA_WEB },
  dentroFachada: { flexGrow: 0, flexShrink: 0, flexBasis: ANCHO_COLUMNA_WEB, width: ANCHO_COLUMNA_WEB },
  ancho: { maxWidth: '100%' },
  vacio: { flex: 1, backgroundColor: colors.bg },
});

// Puerta de sesión única para TODA la app: cubre deep links a pantallas
// protegidas sin sesión y la expiración/cierre de sesión en caliente, no solo
// el arranque en '/'. Antes cada pantalla dependía de su propio userId.
function ProtectedStack() {
  const { session, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();
  const { estado: estadoEdad } = useEdadMinima();
  const edadConfirmada = estadoEdad === 'confirmada';

  // Solo con sesión: un deep link desde una notificación no debe saltarse la
  // puerta de autenticación.
  useNotificationRouting(!loading && !!session && edadConfirmada);

  // Con sesión iniciada, se registra el dispositivo para que el coach pueda
  // alcanzarte sin que abras la app. Silencioso: en emulador o sin permiso
  // simplemente no hay token que guardar.
  useEffect(() => {
    if (!loading && session && edadConfirmada) registrarDispositivo();
  }, [loading, session, edadConfirmada]);

  // La tienda (RevenueCat) va a nombre del uuid de Supabase: con él escribe el
  // webhook. Se ata al entrar y se suelta al salir, sea cual sea el camino
  // (Perfil, borrar la cuenta, sesión caducada). Sin tienda en esta build, no
  // hace nada.
  const userId = session?.user.id ?? null;
  useEffect(() => {
    if (!loading) identificarEnTienda(userId);
  }, [loading, userId]);

  // El idioma del coach: carga la preferencia del teléfono, decide la de
  // arranque si no la hay (cuentas que ya existían → es; nuevas → automático)
  // y deja `profiles.locale` con el idioma efectivo. Tolerante: sin la
  // columna (migración de Seguridad aún sin aplicar) no escribe nada.
  useEffect(() => {
    if (loading || !userId) return;
    return sincronizarIdioma(userId);
  }, [loading, userId]);

  // La zona horaria del teléfono en `profiles.timezone`: al registrarse o
  // entrar, y al volver a la app por si se ha viajado.
  useEffect(() => {
    if (loading || !userId) return;
    return sincronizarZona(userId);
  }, [loading, userId]);

  // El almacén de los entrenos medidos es el de IRON: sin esto, se retienen y no pagan.
  useEffect(() => {
    if (userId) fijarAlmacenEntrenos({ guardar: guardarEntrenoMedido, listarRecientes: listarEntrenosRecientes });
  }, [userId]);

  // El buzón de entrenos medidos solo corre con sesión y permiso de salud. Sin
  // permiso confirmado (no por un fallo de red) el GPS se apaga: su pantalla
  // queda tapada y no habría desde dónde pararlo. Lo que espera en los buzones
  // se retiene; solo un borrado expreso lo elimina (`borrarCopiasLocales`).
  const { accepted: saludAceptada, medicionActiva, loading: saludCargando, error: saludError } = useHealthConsent();
  useEffect(() => {
    if (Platform.OS !== 'ios' || loading || !userId || !edadConfirmada) return;
    // El permiso antiguo no enciende la medición: hasta activarla, todo espera.
    if (saludAceptada) return medicionActiva ? arrancarBuzon(userId) : undefined;
    if (!saludCargando && !saludError) gpsDescartar();
  }, [loading, userId, edadConfirmada, saludAceptada, medicionActiva, saludCargando, saludError]);

  // Una sesión GPS es de la cuenta que la empezó: sin sesión o con otra, fuera.
  const usuarioPrevio = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'ios' || loading) return;
    if (!userId || (usuarioPrevio.current !== null && usuarioPrevio.current !== userId)) gpsDescartar();
    usuarioPrevio.current = userId;
  }, [loading, userId]);

  // El reloj no mide sin este permiso. Con un fallo de red se queda lo último
  // que supo: un corte no debe dejarle sin entrenar.
  useEffect(() => {
    if (Platform.OS !== 'ios' || loading) return;
    if (!userId) publicarPermisoSalud(null);
    else if (!saludCargando && !saludError) publicarPermisoSalud({ aceptada: saludAceptada, dueno: userId });
  }, [loading, userId, saludAceptada, saludCargando, saludError]);

  useEffect(() => {
    if (loading) return;
    const inAuthArea = segments[0] === 'login' || segments[0] === 'empezar';
    // `c` (nivl://c/CODIGO) también es pública: guarda el código de creador y
    // salta sola a '/'. Sin esto el guard iba a /login antes de guardarlo.
    // `auth` (nivl://auth/confirmar y /restablecer) llega sin sesión: es el
    // enlace del correo el que la abre.
    const inPublicArea = inAuthArea || segments[0] === 'c' || segments[0] === 'auth' || (GALERIA && segments[0] === 'kit');
    if (!session && !inPublicArea) {
      router.replace('/empezar' as never);
    } else if (session && inAuthArea) {
      // A la raíz, no a las pestañas: `index.tsx` es quien mira
      // `onboarding_done` y decide entre el onboarding y Hoy. Ir directo a
      // '/(tabs)' dejaba a toda cuenta nueva sin onboarding ni firma. No hay
      // bucle: en '/' ya no se está en el área de acceso, así que esta rama no
      // vuelve a dispararse.
      router.replace('/');
    }
  }, [session, loading, segments, router]);

  return (
    <ColumnaWeb conNavegacion={!loading && !!session && edadConfirmada}>
      <Stack
        screenLayout={({ children, route }) => <EdadMinimaGuard routeName={route.name}><HealthConsentGuard routeName={route.name}>{children}</HealthConsentGuard></EdadMinimaGuard>}
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </ColumnaWeb>
  );
}

// Portal de creadores (EXPO_PUBLIC_SITIO=creadores, `src/lib/sitio.ts`): solo
// el login y /creador. Sin sesión todo va al login; con sesión, a /creador. Es
// un árbol aparte a propósito: aquí no se monta nada de la app (avisos,
// dispositivo, tienda, consentimiento de salud con su realtime, celebraciones,
// confirmación de edad) y ninguna otra pantalla llega a montarse: el
// `screenLayout` las deja en blanco mientras la puerta redirige.
function PortalStack() {
  const { session, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const destino = destinoPortal(segments[0], !!session);
    if (destino) router.replace(destino);
  }, [session, loading, segments, router]);

  return (
    <ColumnaWeb>
      <Stack
        // Se pinta solo la pantalla en la que la puerta deja quedarse: ni
        // /creador sin sesión (llamaría a las RPC sin token) ni el resto de
        // la app con ella.
        screenLayout={({ children, route }) =>
          !loading && destinoPortal(route.name, !!session) === null ? children : <View style={webStyles.vacio} />
        }
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      />
    </ColumnaWeb>
  );
}

export default function RootLayout() {
  // Playfair para la marca, los títulos y las cifras; Outfit para todo lo que habla.
  const [loaded, error] = useFonts({
    PlayfairDisplay_700Bold,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
    // IRON (lámina 2 de la P01): el 400 de lo secundario.
    Outfit_400Regular,
    // Rótulos de la rueda de modos y su recarga (P01: Outfit 800), y las cifras y botones de IRON.
    Outfit_800ExtraBold,
  });

  // El idioma de la interfaz (en 1.0.10, siempre es). Cambiarlo remonta el
  // árbol entero (`key` de abajo): sin react-i18next y con el React Compiler,
  // es lo que garantiza que ningún texto se quede en el idioma anterior.
  const interfaz = useIdiomaInterfaz();

  // Modos F1: con el flag `idiomas_activos` encendido, la interfaz sigue a la
  // preferencia de idioma (la misma que el coach). Apagado (por defecto, y si
  // el servidor no responde), español como en 1.0.10.
  const { idiomas_activos: idiomasActivos } = useFlags();
  useEffect(() => {
    activarIdiomasInterfaz(idiomasActivos);
  }, [idiomasActivos]);

  // Espacio en pestañas y casillas, teclas de desplazar y arrastre de las tiras.
  useEffect(() => (Platform.OS === 'web' ? instalarEntradaWeb() : undefined), []);

  // El HTML de `web.output: single` sale sin idioma: lectores de pantalla y
  // traductores lo leían como inglés. El pseudoidioma (xx) se anuncia como es.
  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = interfaz === 'xx' ? 'es' : interfaz;
  }, [interfaz]);

  // El portal no se indexa. Con `web.output: single` no hay +html.tsx que
  // valga: la meta se pone al arrancar. La garantía es la cabecera
  // X-Robots-Tag del despliegue (R4); esto es para quien ejecute el JS.
  useEffect(() => {
    if (!SITIO_CREADORES || typeof document === 'undefined') return;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow'; // i18n-ok: valor técnico de la meta, no se lee
    document.head.appendChild(meta);
    document.title = t('raiz:portal.tituloDocumento');
  }, []);

  // Embudo anónimo (docs/modos/F1-analitica.md): la apertura de hoy y, al
  // volver a primer plano, la del día siguiente. No en el portal de creadores.
  // No envía nada mientras el flag `analitica_activa` esté apagado.
  useEffect(() => {
    if (SITIO_CREADORES || Platform.OS === 'web') return;
    return arrancarAnalitica();
  }, []);

  useEffect(() => {
    // También con error: si una fuente falla, ocultar el splash igualmente para
    // no quedar en pantalla negra permanente.
    if (loaded || error) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [loaded, error]);

  if (!loaded && !error) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  // GestureHandlerRootView en la raíz: el gesto del emblema de modos (rueda
  // P01) lo necesita. Es una vista flex: 1 sin nada más; no cambia lo que se pinta.
  return (
    <GestureHandlerRootView style={rootStyles.raiz}>
      <ErrorBoundary key={interfaz}>
        <AuthProvider>
          <StatusBar style="light" />
          {SITIO_CREADORES ? (
            <PortalStack />
          ) : (
            // Por fuera de ColumnaWeb: en web la ceremonia y el toast cubren toda la ventana.
            // ModoProvider: con `modos_activos` apagado no lee nada y todo es General.
            <ModoProvider>
              <CelebracionProvider>
                <EdadMinimaProvider>
                  <HealthConsentProvider><HuecoTecladoAndroid><ProtectedStack /></HuecoTecladoAndroid></HealthConsentProvider>
                </EdadMinimaProvider>
              </CelebracionProvider>
            </ModoProvider>
          )}
        </AuthProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

const rootStyles = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: colors.bg },
});
