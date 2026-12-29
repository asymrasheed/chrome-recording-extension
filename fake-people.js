// Fake Data: made-up people for each country. Names are common ones combined at
// random; city, state and postal code belong together; streets are invented.
// "#" in phone numbers is a random digit. `reserved` marks countries whose
// numbers come from ranges set aside for fiction, so they reach nobody.

const split = (text) => text.split(" ");
// "City|State|Code|Postal code"
const places = (text) => text.split(";").map((p) => p.trim().split("|"));

export const COUNTRIES = {
  US: {
    name: "United States", aliases: ["USA", "US", "United States of America"], iso3: "USA", dial: "+1", date: "MM/DD/YYYY",
    men: split("James Michael David Daniel Matthew Andrew Joshua Ryan Tyler Marcus Ethan Lucas"),
    women: split("Emily Jessica Sarah Ashley Megan Olivia Hannah Grace Chloe Natalie Avery Nicole"),
    last: split("Smith Johnson Williams Brown Miller Davis Wilson Anderson Taylor Moore Jackson Harris Walker Bennett"),
    streets: ["Maple Street", "Oak Avenue", "Cedar Lane", "Washington Street", "Park Avenue", "Lakeview Drive"], street: "{n} {s}", unit: "Apt {n}",
    places: places("New York|New York|NY|10001; Los Angeles|California|CA|90012; Chicago|Illinois|IL|60601; Houston|Texas|TX|77002; Phoenix|Arizona|AZ|85004; Seattle|Washington|WA|98101; Denver|Colorado|CO|80202; Boston|Massachusetts|MA|02108; Atlanta|Georgia|GA|30303; Miami|Florida|FL|33130"),
    phones: ["(212) 555-01##", "(312) 555-01##", "(206) 555-01##", "(404) 555-01##"], intl: (d) => `+1${d}`, reserved: true,
  },
  GB: {
    name: "United Kingdom", aliases: ["UK", "Great Britain", "England"], iso3: "GBR", dial: "+44", date: "DD/MM/YYYY",
    men: split("Oliver Harry George Jack Thomas Samuel Callum Lewis Edward Alfie"),
    women: split("Amelia Isla Poppy Charlotte Freya Eleanor Lucy Imogen Alice Holly"),
    last: split("Smith Jones Taylor Hughes Davies Evans Roberts Wright Thompson Clarke Turner Hill"),
    streets: ["High Street", "Station Road", "Church Lane", "Victoria Road", "Mill Lane", "Kings Road"], street: "{n} {s}", unit: "Flat {n}",
    places: places("London|Greater London|LND|EC1A 1BB; Manchester|Greater Manchester|GTM|M1 1AE; Birmingham|West Midlands|WMD|B1 1BB; Leeds|West Yorkshire|WYK|LS1 4AP; Bristol|Bristol|BST|BS1 4ST; Liverpool|Merseyside|MSY|L1 8JQ"),
    phones: ["07700 900###"], intl: (d) => `+44${d.slice(1)}`, reserved: true,
  },
  CA: {
    name: "Canada", aliases: ["CA"], iso3: "CAN", dial: "+1", date: "YYYY-MM-DD",
    men: split("Liam Noah William Logan Benjamin Nathan Owen Gabriel Connor"),
    women: split("Emma Sophie Abigail Claire Zoe Maya Audrey Madison Leah"),
    last: split("Tremblay Martin Roy Campbell MacDonald Wilson Gagnon Stewart Fraser Singh Chen"),
    streets: ["King Street", "Queen Street", "Main Street", "Elm Street", "Birch Avenue"], street: "{n} {s}", unit: "Unit {n}",
    places: places("Toronto|Ontario|ON|M5H 2N2; Vancouver|British Columbia|BC|V6B 1A1; Montreal|Quebec|QC|H2Y 1C6; Calgary|Alberta|AB|T2P 1J9; Ottawa|Ontario|ON|K1P 5G4; Halifax|Nova Scotia|NS|B3J 1S9"),
    phones: ["(416) 555-01##", "(604) 555-01##", "(514) 555-01##"], intl: (d) => `+1${d}`, reserved: true,
  },
  AU: {
    name: "Australia", aliases: ["AU"], iso3: "AUS", dial: "+61", date: "DD/MM/YYYY",
    men: split("Jack William Cooper Lachlan Riley Hamish Angus Mitchell"),
    women: split("Charlotte Matilda Ruby Isabella Georgia Tahlia Sienna Bridget"),
    last: split("Smith Nguyen Kelly Ryan Walker Murphy Campbell King Robinson"),
    streets: ["George Street", "Collins Street", "Beach Road", "Wattle Street", "Banksia Avenue"], street: "{n} {s}", unit: "Unit {n}",
    places: places("Sydney|New South Wales|NSW|2000; Melbourne|Victoria|VIC|3000; Brisbane|Queensland|QLD|4000; Perth|Western Australia|WA|6000; Adelaide|South Australia|SA|5000; Hobart|Tasmania|TAS|7000"),
    phones: ["0491 570 156", "0491 570 157", "0491 570 158", "0491 570 159"], intl: (d) => `+61${d.slice(1)}`, reserved: true,
  },
  DE: {
    name: "Germany", aliases: ["DE", "Deutschland"], iso3: "DEU", dial: "+49", date: "DD.MM.YYYY",
    men: split("Lukas Jonas Maximilian Felix Paul Jürgen Stefan Tobias Moritz"),
    women: split("Anna Lena Marie Sophie Katharina Greta Heike Johanna Jana"),
    last: split("Müller Schmidt Schneider Fischer Weber Wagner Becker Hoffmann Schäfer Koch"),
    streets: ["Hauptstraße", "Bahnhofstraße", "Gartenweg", "Lindenstraße", "Schulstraße"], street: "{s} {n}", unit: "Whg. {n}",
    places: places("Berlin|Berlin|BE|10115; Hamburg|Hamburg|HH|20095; München|Bayern|BY|80331; Köln|Nordrhein-Westfalen|NW|50667; Frankfurt am Main|Hessen|HE|60311; Stuttgart|Baden-Württemberg|BW|70173"),
    phones: ["0171 39200##"], intl: (d) => `+49${d.slice(1)}`, reserved: true,
  },
  FR: {
    name: "France", aliases: ["FR"], iso3: "FRA", dial: "+33", date: "DD/MM/YYYY",
    men: split("Lucas Hugo Louis Antoine Théo Julien Mathieu Étienne Nicolas"),
    women: split("Camille Léa Manon Chloé Inès Juliette Élodie Margaux Claire"),
    last: split("Martin Bernard Dubois Moreau Laurent Lefèvre Garnier Rousseau Fontaine"),
    streets: ["rue de la Paix", "rue Victor Hugo", "avenue de la République", "rue des Lilas", "rue du Moulin"], street: "{n} {s}", unit: "Appt {n}",
    places: places("Paris|Île-de-France|IDF|75001; Lyon|Auvergne-Rhône-Alpes|ARA|69001; Marseille|Provence-Alpes-Côte d'Azur|PAC|13001; Toulouse|Occitanie|OCC|31000; Lille|Hauts-de-France|HDF|59000; Nantes|Pays de la Loire|PDL|44000"),
    phones: ["06 39 98 ## ##"], intl: (d) => `+33${d.slice(1)}`, reserved: true,
  },
  ES: {
    name: "Spain", aliases: ["ES", "España"], iso3: "ESP", dial: "+34", date: "DD/MM/YYYY",
    men: split("Alejandro Pablo Diego Javier Carlos Sergio Álvaro Manuel"),
    women: split("Lucía María Paula Carmen Sofía Elena Marta Alba"),
    last: split("García Martínez López Sánchez Pérez Gómez Ruiz Navarro Torres"),
    streets: ["Calle Mayor", "Calle del Sol", "Avenida de la Constitución", "Calle Real", "Calle Nueva"], street: "{s}, {n}", unit: "Piso {n}",
    places: places("Madrid|Madrid|M|28001; Barcelona|Barcelona|B|08001; Valencia|Valencia|V|46001; Sevilla|Sevilla|SE|41001; Bilbao|Vizcaya|BI|48001; Zaragoza|Zaragoza|Z|50001"),
    phones: ["612 ### ###", "655 ### ###"], intl: (d) => `+34${d}`,
  },
  IT: {
    name: "Italy", aliases: ["IT", "Italia"], iso3: "ITA", dial: "+39", date: "DD/MM/YYYY",
    men: split("Leonardo Francesco Alessandro Lorenzo Matteo Andrea Riccardo Davide"),
    women: split("Giulia Aurora Alice Martina Chiara Francesca Elisa Beatrice"),
    last: split("Rossi Russo Ferrari Esposito Bianchi Romano Colombo Ricci Marino"),
    streets: ["Via Roma", "Via Garibaldi", "Corso Italia", "Via Dante", "Via Mazzini"], street: "{s} {n}", unit: "Interno {n}",
    places: places("Roma|Roma|RM|00184; Milano|Milano|MI|20121; Napoli|Napoli|NA|80132; Torino|Torino|TO|10121; Firenze|Firenze|FI|50122; Bologna|Bologna|BO|40121"),
    phones: ["333 ### ####", "347 ### ####"], intl: (d) => `+39${d}`,
  },
  NL: {
    name: "Netherlands", aliases: ["NL", "Nederland", "The Netherlands"], iso3: "NLD", dial: "+31", date: "DD-MM-YYYY",
    men: split("Daan Sem Lars Bram Thijs Jeroen Ruben Pieter"),
    women: split("Sanne Lotte Fleur Anouk Femke Noor Eva Marieke"),
    last: split("Jansen Bakker Visser Smit Meijer Mulder Bos Vos Peters"),
    streets: ["Kerkstraat", "Dorpsstraat", "Molenweg", "Schoolstraat", "Julianalaan"], street: "{s} {n}", unit: "Unit {n}",
    places: places("Amsterdam|Noord-Holland|NH|1012 JS; Rotterdam|Zuid-Holland|ZH|3011 AD; Utrecht|Utrecht|UT|3511 LN; Eindhoven|Noord-Brabant|NB|5611 AZ; Groningen|Groningen|GR|9711 LM"),
    phones: ["06 ########"], intl: (d) => `+31${d.slice(1)}`,
  },
  BR: {
    name: "Brazil", aliases: ["BR", "Brasil"], iso3: "BRA", dial: "+55", date: "DD/MM/YYYY",
    men: split("João Pedro Gabriel Rafael Thiago Bruno Felipe Gustavo"),
    women: split("Ana Beatriz Larissa Camila Fernanda Juliana Letícia Mariana"),
    last: split("Silva Santos Oliveira Souza Pereira Costa Almeida Ribeiro Carvalho"),
    streets: ["Rua das Flores", "Avenida Brasil", "Rua São José", "Rua XV de Novembro", "Avenida Central"], street: "{s}, {n}", unit: "Apto {n}",
    places: places("São Paulo|São Paulo|SP|01001-000; Rio de Janeiro|Rio de Janeiro|RJ|20040-002; Belo Horizonte|Minas Gerais|MG|30110-000; Salvador|Bahia|BA|40020-000; Curitiba|Paraná|PR|80010-000; Porto Alegre|Rio Grande do Sul|RS|90010-000"),
    phones: ["(11) 9####-####", "(21) 9####-####"], intl: (d) => `+55${d}`,
  },
  IN: {
    name: "India", aliases: ["IN"], iso3: "IND", dial: "+91", date: "DD/MM/YYYY",
    men: split("Aarav Rohan Arjun Vikram Karan Rahul Aditya Sanjay Nikhil"),
    women: split("Priya Ananya Kavya Neha Pooja Shreya Meera Divya Isha"),
    last: split("Sharma Patel Gupta Kumar Reddy Nair Iyer Mehta Joshi Verma"),
    streets: ["MG Road", "Nehru Street", "Station Road", "Gandhi Nagar", "Lake View Road"], street: "{n}, {s}", unit: "Flat {n}",
    places: places("Mumbai|Maharashtra|MH|400001; New Delhi|Delhi|DL|110001; Bengaluru|Karnataka|KA|560001; Chennai|Tamil Nadu|TN|600001; Hyderabad|Telangana|TS|500001; Kolkata|West Bengal|WB|700001; Pune|Maharashtra|MH|411001"),
    phones: ["98### #####", "97### #####"], intl: (d) => `+91${d}`,
  },
  PK: {
    name: "Pakistan", aliases: ["PK"], iso3: "PAK", dial: "+92", date: "DD/MM/YYYY",
    men: split("Ali Ahmed Hassan Usama Bilal Hamza Omar Faisal Imran Zain"),
    women: split("Ayesha Fatima Zainab Maryam Hira Sana Amna Mahnoor Iqra"),
    last: split("Khan Ahmed Malik Butt Chaudhry Qureshi Sheikh Siddiqui Raza Mirza"),
    streets: ["Main Boulevard", "Mall Road", "Jinnah Road", "Canal Road", "Garden Road"], street: "House {n}, {s}", unit: "Flat {n}",
    places: places("Karachi|Sindh|SD|74200; Lahore|Punjab|PB|54000; Islamabad|Islamabad Capital Territory|IS|44000; Rawalpindi|Punjab|PB|46000; Faisalabad|Punjab|PB|38000; Peshawar|Khyber Pakhtunkhwa|KP|25000; Quetta|Balochistan|BA|87300"),
    phones: ["0300 #######", "0321 #######", "0333 #######"], intl: (d) => `+92${d.slice(1)}`,
  },
  AE: {
    name: "United Arab Emirates", aliases: ["AE", "UAE"], iso3: "ARE", dial: "+971", date: "DD/MM/YYYY",
    men: split("Omar Khalid Yousef Saeed Hamad Rashid Tariq Sultan"),
    women: split("Mariam Noura Layla Hessa Salma Reem Amira Shamma"),
    last: split("Mansoor Rahman Haddad Nasser Saleh Farouk Darwish Karim"),
    streets: ["Al Wasl Road", "Corniche Road", "Al Khail Street", "Marina Walk", "Garden Street"], street: "Building {n}, {s}", unit: "Office {n}",
    places: places("Dubai|Dubai|DU|00000; Abu Dhabi|Abu Dhabi|AZ|00000; Sharjah|Sharjah|SH|00000; Ajman|Ajman|AJ|00000"),
    phones: ["050 ### ####", "055 ### ####"], intl: (d) => `+971${d.slice(1)}`,
  },
};

export const JOBS = ["Project Manager", "Software Engineer", "Graphic Designer", "Accountant", "Sales Manager", "Marketing Specialist", "Data Analyst", "Customer Support Lead", "Operations Manager", "Product Designer", "HR Coordinator", "Teacher"];
export const COMPANY_WORDS = [split("Bright Blue North Silver Green Summit Harbor Urban Prime Nova Cedar Clear"), split("Works Labs Systems Trading Studio Logistics Foods Media Solutions Partners Supply Digital")];
export const DEPARTMENTS = split("Marketing Sales Finance Operations Engineering Support Design");
export const PRODUCTS = [split("Classic Compact Premium Everyday Modern Lightweight Wireless Soft"), split("Backpack Lamp Keyboard Jacket Mug Notebook Chair Speaker Bottle Headphones")];
export const COLORS = split("Red Blue Green Black White Orange Purple Yellow Grey");
export const SENTENCES = [
  "The meeting went well and everyone agreed on the next steps.",
  "I would like to know more about the options and how long delivery takes.",
  "We changed the layout last week and the new version is much easier to use.",
  "Please send the details when you have a moment.",
  "The order arrived on time and the packaging was in good condition.",
  "Our team is based in two offices and works together every day.",
  "This is sample text used to test how the form handles a normal answer.",
  "The weather was mild, so we took the long way home through the park.",
  "A short summary is enough for now and the full report can follow later.",
  "She found the right page quickly and finished the task in a few minutes.",
  "There are three colours to choose from and each comes in four sizes.",
  "He asked a simple question and got a clear and friendly reply.",
];
export const SUBJECTS = ["Question about my order", "Request for more information", "Feedback on the new website", "Help with my account", "Booking for next month"];
