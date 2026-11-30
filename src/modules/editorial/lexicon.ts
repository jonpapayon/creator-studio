import { norm } from './text';

/**
 * Léxico de conceptos visualizables (español → búsqueda en inglés).
 *
 * Cada entrada define:
 *  - forms:  formas en español (normalizadas sin acentos) que activan el concepto.
 *  - query:  consulta en inglés para el proveedor de stock.
 *  - terms:  términos que DEBEN aparecer en la descripción del recurso (slug/alt) para
 *            aceptarlo. Así nunca se usa un recurso que no muestra lo que se dice.
 *  - weight: qué tan visual/concreto es (1 = abstracto con metáfora visual clara, 3 = muy concreto).
 *
 * Extensible sin tocar el motor: añadir filas o usar config/lexicon.custom.json.
 */
export interface Concept {
  id: string;
  forms: string[];
  query: string;
  terms: string[];
  category: string;
  weight: number;
  /** Términos que indican que el recurso NO muestra el concepto literal (p. ej. "apple blossom"). */
  exclude: string[];
}

/** Exclusiones por concepto + globales (logos de marcas, ilustraciones). */
const EXCLUDE: Record<string, string[]> = {
  manzana: ['blossom', 'bloom', 'blooming', 'flower', 'flowers', 'iphone', 'macbook', 'logo', 'juice'],
  naranja: ['color', 'paint', 'juice'],
  pan: ['pan', 'frying', 'peter'],
  ratón: ['computer'],
  red: ['red', 'color'],
};
const GLOBAL_EXCLUDE = ['logo', 'brand', 'trademark'];

type Row = [forms: string, query: string, terms: string, category: string, weight: number];

const ROWS: Row[] = [
  // Trabajo y oficios
  ['pescador|pescadores|pesca|pescar|pescando', 'fisherman fishing', 'fish,fishing,fisherman,angler', 'trabajo', 3],
  ['agricultor|agricultores|campesino|campesinos|agricultura|cosecha|cosechas', 'farmer harvest field', 'farm,farmer,harvest,field,agriculture,crop', 'trabajo', 3],
  ['granja|granjas', 'farm', 'farm,barn,farmland', 'trabajo', 3],
  ['fabrica|fabricas|manufactura|industria|industrial', 'factory production line', 'factory,industry,industrial,manufacturing,production', 'trabajo', 3],
  ['obrero|obreros|trabajador|trabajadores|empleado|empleados', 'workers working', 'worker,workers,working,employee,employees,staff', 'trabajo', 2],
  ['oficina|oficinas', 'office work', 'office,desk,workplace', 'trabajo', 3],
  ['construccion|constructora|albanil|edificio|edificios|rascacielos', 'construction building', 'construction,building,skyscraper,crane,builder', 'trabajo', 3],
  ['medico|medicos|doctor|doctora|hospital|hospitales|salud', 'doctor hospital', 'doctor,hospital,medical,nurse,clinic,health', 'salud', 3],
  ['maestro|maestra|maestros|profesor|profesora|escuela|escuelas|clase|aula', 'teacher classroom', 'teacher,classroom,school,class,student', 'educacion', 3],
  ['estudiante|estudiantes|universidad|universidades|estudiar', 'students studying university', 'student,students,university,college,studying,study', 'educacion', 3],
  ['chef|cocinero|cocinera|cocinar|cocina|restaurante|restaurantes', 'chef cooking restaurant', 'chef,cook,cooking,kitchen,restaurant', 'comida', 3],
  ['programador|programadores|programar|programacion|codigo|software|desarrollador', 'programmer coding', 'code,coding,programmer,programming,developer,software', 'tecnologia', 3],
  ['emprendedor|emprendedores|emprender|emprendimiento|startup|startups', 'entrepreneur startup team', 'entrepreneur,startup,business,team,founder', 'negocios', 2],
  ['vendedor|vendedores|vender|ventas|venta', 'salesperson selling customer', 'sale,sales,selling,seller,customer,shop', 'negocios', 2],
  ['repartidor|repartidores|entrega|entregas|paqueteria|envio|envios', 'delivery package courier', 'delivery,package,courier,parcel,shipping', 'negocios', 3],
  ['taxi|taxista|uber|chofer', 'taxi driver city', 'taxi,cab,driver', 'transporte', 3],
  // Comida y mercado
  ['manzana|manzanas', 'apples', 'apple,apples', 'comida', 3],
  ['naranja|naranjas', 'oranges fruit', 'orange,oranges', 'comida', 3],
  ['platano|platanos|banana|bananas', 'bananas', 'banana,bananas', 'comida', 3],
  ['aguacate|aguacates', 'avocado', 'avocado,avocados', 'comida', 3],
  ['tomate|tomates|jitomate|jitomates', 'tomatoes', 'tomato,tomatoes', 'comida', 3],
  ['fruta|frutas|verdura|verduras|vegetales', 'fruits vegetables market', 'fruit,fruits,vegetable,vegetables,produce', 'comida', 3],
  ['tortilla|tortillas|maiz', 'corn tortillas', 'tortilla,tortillas,corn,maize', 'comida', 3],
  ['pan|panaderia|panadero', 'bread bakery', 'bread,bakery,baker', 'comida', 3],
  ['cafe|cafeteria|cafes', 'coffee cup cafe', 'coffee,cafe,espresso,barista', 'comida', 3],
  ['carne|carniceria', 'meat butcher', 'meat,butcher,beef', 'comida', 3],
  ['pescado|pescados|mariscos', 'fresh fish market', 'fish,seafood', 'comida', 3],
  ['leche|lacteos', 'milk', 'milk,dairy', 'comida', 3],
  ['huevo|huevos', 'eggs', 'egg,eggs', 'comida', 3],
  ['comida|alimento|alimentos|comer', 'food meal', 'food,meal,eating,dish', 'comida', 2],
  ['supermercado|supermercados|super|tienda|tiendas|abarrotes', 'supermarket shopping', 'supermarket,grocery,store,shop,shopping', 'economia', 3],
  ['mercado|mercados|tianguis', 'street market stalls', 'market,stall,vendor,bazaar', 'economia', 3],
  ['comprar|compra|compras|consumidor|consumidores|consumo', 'shopping customer buying', 'shopping,buying,customer,purchase,shop,store', 'economia', 2],
  ['precio|precios|caro|cara|caros|barato|baratos|costo|costos|cuesta', 'price tag shopping', 'price,prices,tag,shopping,supermarket,grocery', 'economia', 2],
  // Economía y finanzas (metáforas visuales concretas, sin estética aspiracional)
  ['inflacion', 'supermarket prices groceries', 'price,prices,supermarket,grocery,groceries,shopping', 'economia', 2],
  ['economia|economico|economica|economias', 'city economy business district', 'city,business,economy,finance,market,street', 'economia', 1],
  ['banco|bancos|bancario|bancaria', 'bank building', 'bank,banking,atm', 'finanzas', 3],
  ['credito|creditos|tarjeta|tarjetas|deuda|deudas|prestamo|prestamos', 'credit card payment', 'card,credit,payment,paying,debt', 'finanzas', 2],
  ['ahorro|ahorros|ahorrar|alcancia', 'saving coins piggy bank', 'saving,savings,piggy,coins,jar', 'finanzas', 2],
  ['inversion|inversiones|invertir|inversionista|inversionistas|bolsa|acciones', 'stock market chart', 'stock,stocks,market,chart,trading,investment,graph', 'finanzas', 2],
  ['impuesto|impuestos|hacienda|sat', 'tax documents paperwork', 'tax,taxes,documents,paperwork,calculator,receipt', 'finanzas', 2],
  ['salario|salarios|sueldo|sueldos|quincena|nomina', 'paycheck salary work', 'salary,paycheck,payment,wage,work', 'finanzas', 1],
  ['moneda|monedas', 'coins', 'coin,coins', 'finanzas', 3],
  ['dinero|billetes|efectivo|pesos|dolares', 'paying with cash', 'cash,money,bills,paying,payment,wallet', 'finanzas', 1],
  ['pago|pagos|pagar|cobrar', 'payment terminal paying', 'payment,paying,pay,terminal,card', 'finanzas', 2],
  ['negocio|negocios|empresa|empresas|compania|companias|corporativo', 'business meeting office', 'business,office,meeting,company,corporate,team', 'negocios', 1],
  ['reunion|reuniones|junta|juntas', 'business meeting', 'meeting,team,conference,discussion', 'negocios', 3],
  ['cliente|clientes', 'customer service shop', 'customer,client,service,shop', 'negocios', 2],
  ['marketing|publicidad|anuncio|anuncios|marca|marcas', 'advertising billboard marketing', 'advertising,billboard,marketing,ad,brand', 'negocios', 2],
  ['exportacion|exportaciones|importacion|importaciones|comercio|aranceles|arancel', 'cargo ship containers port', 'cargo,container,containers,port,ship,shipping,trade', 'economia', 3],
  ['puerto|puertos|barco|barcos|buque', 'cargo ship port', 'ship,port,boat,cargo,harbor', 'transporte', 3],
  ['petroleo|gasolina|combustible|gasolinera', 'oil gas station fuel', 'oil,gas,fuel,petrol,station,refinery,pump', 'energia', 3],
  ['energia|electricidad|luz', 'power lines electricity', 'electricity,power,energy,lines,grid', 'energia', 2],
  ['solar|paneles', 'solar panels', 'solar,panel,panels', 'energia', 3],
  ['viento|eolica|eolico', 'wind turbines', 'wind,turbine,turbines', 'energia', 3],
  ['casa|casas|vivienda|viviendas|hogar|renta|rentar|alquiler|hipoteca', 'houses neighborhood', 'house,houses,home,homes,neighborhood,residential', 'economia', 2],
  ['ciudad|ciudades|urbano|urbana', 'city aerial view', 'city,urban,aerial,skyline,downtown,street', 'lugares', 2],
  // Tecnología
  ['tecnologia|tecnologico|tecnologica|tecnologicas', 'technology devices', 'technology,tech,device,digital,computer', 'tecnologia', 1],
  ['inteligencia|ia|algoritmo|algoritmos|robot|robots|automatizacion', 'artificial intelligence technology', 'ai,artificial,intelligence,robot,technology,digital,data', 'tecnologia', 2],
  ['computadora|computadoras|laptop|ordenador', 'laptop computer work', 'laptop,computer,typing', 'tecnologia', 3],
  ['celular|celulares|telefono|telefonos|smartphone|movil', 'smartphone hands scrolling', 'phone,smartphone,mobile,cellphone,scrolling', 'tecnologia', 3],
  ['internet|red|redes|online|digital', 'internet network digital', 'internet,network,digital,online,data,connection', 'tecnologia', 1],
  ['aplicacion|aplicaciones|app|apps', 'smartphone app', 'app,apps,application,phone,smartphone', 'tecnologia', 2],
  ['chip|chips|semiconductor|semiconductores|procesador', 'computer chip circuit board', 'chip,circuit,semiconductor,processor,board', 'tecnologia', 3],
  ['datos|informacion|estadisticas', 'data analytics charts', 'data,analytics,chart,charts,graph,statistics', 'tecnologia', 1],
  ['videojuego|videojuegos|gamer|consola', 'video games playing', 'game,games,gaming,gamer,console,controller', 'tecnologia', 3],
  // Transporte y lugares
  ['coche|coches|carro|carros|auto|autos|automovil|vehiculo|vehiculos', 'cars traffic street', 'car,cars,traffic,vehicle,street,road', 'transporte', 2],
  ['trafico|transito|embotellamiento', 'traffic jam', 'traffic,cars,road,highway', 'transporte', 3],
  ['avion|aviones|aeropuerto|vuelo|vuelos', 'airplane airport', 'airplane,plane,airport,flight,aircraft', 'transporte', 3],
  ['tren|trenes|metro', 'train station', 'train,subway,metro,railway,station', 'transporte', 3],
  ['camion|camiones|trailer', 'truck highway', 'truck,trucks,highway,lorry', 'transporte', 3],
  ['bicicleta|bicicletas', 'bicycle riding', 'bicycle,bike,cycling', 'transporte', 3],
  ['carretera|carreteras|autopista', 'highway road', 'highway,road,motorway', 'transporte', 3],
  ['playa|playas|mar|oceano', 'beach ocean waves', 'beach,ocean,sea,waves,coast', 'naturaleza', 3],
  ['montana|montanas', 'mountains landscape', 'mountain,mountains,landscape', 'naturaleza', 3],
  ['bosque|bosques|arbol|arboles|selva', 'forest trees', 'forest,tree,trees,jungle,woods', 'naturaleza', 3],
  ['rio|rios|lago|lagos', 'river lake', 'river,lake,water', 'naturaleza', 3],
  ['agua', 'water pouring', 'water', 'naturaleza', 2],
  ['lluvia|tormenta|clima', 'rain storm', 'rain,storm,weather,clouds', 'naturaleza', 3],
  ['sequia|desierto', 'dry land drought desert', 'drought,dry,desert,arid', 'naturaleza', 3],
  ['planeta|tierra|mundo|mundial|global', 'earth globe planet', 'earth,globe,planet,world', 'mundo', 1],
  ['mapa|mapas|pais|paises|frontera|fronteras', 'world map', 'map,maps,globe,world,border', 'mundo', 1],
  // Personas y vida cotidiana
  ['familia|familias|hijos|hijo|hija|padres|mama|papa', 'family at home', 'family,parents,children,kids,home', 'personas', 2],
  ['nino|ninos|nina|ninas|infancia', 'children playing', 'child,children,kid,kids,playing', 'personas', 3],
  ['persona|personas|gente|sociedad|poblacion', 'people walking street', 'people,crowd,walking,street,person', 'personas', 1],
  ['amigo|amigos|amistad', 'friends talking', 'friends,friend,talking,group', 'personas', 2],
  ['deporte|deportes|futbol|ejercicio|gimnasio', 'sport exercise', 'sport,sports,football,soccer,exercise,gym,fitness', 'personas', 3],
  ['libro|libros|leer|lectura|biblioteca', 'reading books', 'book,books,reading,library', 'educacion', 3],
  ['musica|cancion|canciones|musico', 'musician playing music', 'music,musician,playing,guitar,piano,concert', 'cultura', 3],
  ['pelicula|peliculas|cine', 'movie theater', 'movie,cinema,film,theater', 'cultura', 3],
  ['reloj|tiempo|horas|minutos', 'clock time passing', 'clock,time,watch,hourglass', 'conceptos', 1],
  ['calendario|fecha|fechas', 'calendar planning', 'calendar,planner,planning,schedule', 'conceptos', 2],
  ['idea|ideas|creatividad|innovacion', 'idea brainstorming notes', 'idea,ideas,brainstorming,notes,creative,lightbulb', 'conceptos', 1],
  ['problema|problemas|crisis', 'stressed person problem', 'stress,stressed,problem,worried,crisis', 'conceptos', 1],
  ['crecimiento|crecer|crecio', 'plant growing', 'growing,growth,plant,sprout', 'conceptos', 1],
  ['gobierno|politica|politicos|presidente|congreso|elecciones|votar|voto', 'government building politics', 'government,politics,parliament,congress,vote,election,capitol', 'politica', 2],
  ['ley|leyes|juez|tribunal|justicia', 'law court justice', 'law,court,justice,judge,gavel', 'politica', 3],
  ['guerra|militar|ejercito|soldados', 'military soldiers', 'military,soldier,soldiers,army', 'politica', 3],
  ['contaminacion|basura|reciclaje|reciclar|plastico', 'pollution waste recycling', 'pollution,waste,trash,garbage,recycling,plastic', 'naturaleza', 3],
  ['telefono|llamada|llamar', 'phone call', 'phone,call,calling,talking', 'tecnologia', 2],
  ['correo|email|mensaje|mensajes', 'typing message phone', 'message,messages,email,typing,texting', 'tecnologia', 2],
  ['caminar|caminando|calle|calles', 'people walking street', 'walking,street,people,sidewalk', 'personas', 2],
];

export const CONCEPTS: Concept[] = ROWS.map(([forms, query, terms, category, weight]) => ({
  id: forms.split('|')[0]!,
  forms: forms.split('|').map(norm),
  query,
  terms: terms.split(','),
  category,
  weight,
  exclude: [...(EXCLUDE[forms.split('|')[0]!] ?? []), ...GLOBAL_EXCLUDE],
}));

const INDEX = new Map<string, Concept>();
for (const c of CONCEPTS) for (const f of c.forms) if (!INDEX.has(f)) INDEX.set(f, c);

/** Busca un concepto visual para una palabra (con plural simple). */
export function lookupConcept(word: string): Concept | null {
  const w = norm(word);
  if (w.length < 2) return null;
  return INDEX.get(w) ?? (w.endsWith('es') ? INDEX.get(w.slice(0, -2)) : undefined) ?? (w.endsWith('s') ? INDEX.get(w.slice(0, -1)) : undefined) ?? null;
}

/** Expresiones donde la palabra NO se usa en sentido literal (no ilustrar). */
export const IDIOMS = [
  'dar luz verde', 'a la luz', 'sacar a la luz', 'echar agua', 'agua pasada', 'pan comido', 'es pan', 'al pan pan',
  'manzana de la discordia', 'en el mismo barco', 'cambiar el chip', 'mundo al reves', 'todo el mundo', 'medio mundo',
  'nada del otro mundo', 'tomar el tiempo', 'al mismo tiempo', 'mucho tiempo', 'poco tiempo', 'a tiempo', 'tiempo de',
  'casa por casa', 'en casa de herrero', 'tierra firme', 'por tierra', 'de vez en cuando', 'a la mano', 'en red',
];
