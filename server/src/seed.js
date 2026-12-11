// Demo data: pharmacies around Pune, a medicine catalog and per-store inventory.
// Prices are sample values for the demo, not live market prices.
import { db, tx } from './db.js';

export const CATEGORIES = [
  'Fever & Pain',
  'Antibiotics',
  'Acidity & Digestion',
  'Allergy, Cold & Cough',
  'Diabetes',
  'Heart & BP',
  'Thyroid',
  'Vitamins & Supplements',
  'First Aid',
  'Devices & Essentials',
];

// [name, brand, generic_name, manufacturer, category, form, pack_size, pack_units, mrp, rx, is_generic]
const MEDICINES = [
  ['Dolo 650 Tablet', 'Dolo', 'Paracetamol 650mg', 'Micro Labs', 'Fever & Pain', 'tablet', 'Strip of 15 tablets', 15, 34, 0, 0],
  ['Calpol 650 Tablet', 'Calpol', 'Paracetamol 650mg', 'GSK', 'Fever & Pain', 'tablet', 'Strip of 15 tablets', 15, 32, 0, 0],
  ['Paracetamol 650mg Tablet', null, 'Paracetamol 650mg', 'Generic', 'Fever & Pain', 'tablet', 'Strip of 15 tablets', 15, 15, 0, 1],
  ['Crocin Advance 500 Tablet', 'Crocin Advance', 'Paracetamol 500mg', 'Haleon', 'Fever & Pain', 'tablet', 'Strip of 20 tablets', 20, 30, 0, 0],
  ['Combiflam Tablet', 'Combiflam', 'Ibuprofen 400mg + Paracetamol 325mg', 'Sanofi', 'Fever & Pain', 'tablet', 'Strip of 20 tablets', 20, 48, 0, 0],
  ['Brufen 400 Tablet', 'Brufen', 'Ibuprofen 400mg', 'Abbott', 'Fever & Pain', 'tablet', 'Strip of 15 tablets', 15, 30, 0, 0],
  ['Meftal-Spas Tablet', 'Meftal-Spas', 'Mefenamic Acid 250mg + Dicyclomine 10mg', 'Blue Cross', 'Fever & Pain', 'tablet', 'Strip of 10 tablets', 10, 50, 1, 0],
  ['Volini Pain Relief Gel 30g', 'Volini', 'Diclofenac + Methyl Salicylate + Menthol', 'Sun Pharma', 'Fever & Pain', 'gel', 'Tube of 30g', null, 140, 0, 0],
  ['Moov Pain Relief Cream 50g', 'Moov', 'Diclofenac + Menthol + Wintergreen Oil', 'Reckitt', 'Fever & Pain', 'cream', 'Tube of 50g', null, 190, 0, 0],

  ['Azithral 500 Tablet', 'Azithral', 'Azithromycin 500mg', 'Alembic', 'Antibiotics', 'tablet', 'Strip of 3 tablets', 3, 119, 1, 0],
  ['Azithromycin 500mg Tablet', null, 'Azithromycin 500mg', 'Generic', 'Antibiotics', 'tablet', 'Strip of 3 tablets', 3, 55, 1, 1],
  ['Augmentin 625 Duo Tablet', 'Augmentin Duo', 'Amoxicillin 500mg + Clavulanic Acid 125mg', 'GSK', 'Antibiotics', 'tablet', 'Strip of 10 tablets', 10, 223, 1, 0],
  ['Moxikind-CV 625 Tablet', 'Moxikind-CV', 'Amoxicillin 500mg + Clavulanic Acid 125mg', 'Mankind', 'Antibiotics', 'tablet', 'Strip of 10 tablets', 10, 190, 1, 0],
  ['Taxim-O 200 Tablet', 'Taxim-O', 'Cefixime 200mg', 'Alkem', 'Antibiotics', 'tablet', 'Strip of 10 tablets', 10, 110, 1, 0],
  ['Cifran 500 Tablet', 'Cifran', 'Ciprofloxacin 500mg', 'Sun Pharma', 'Antibiotics', 'tablet', 'Strip of 10 tablets', 10, 75, 1, 0],
  ['Metrogyl 400 Tablet', 'Metrogyl', 'Metronidazole 400mg', 'J B Chemicals', 'Antibiotics', 'tablet', 'Strip of 15 tablets', 15, 25, 1, 0],

  ['Pan 40 Tablet', 'Pan', 'Pantoprazole 40mg', 'Alkem', 'Acidity & Digestion', 'tablet', 'Strip of 15 tablets', 15, 155, 1, 0],
  ['Pantocid 40 Tablet', 'Pantocid', 'Pantoprazole 40mg', 'Sun Pharma', 'Acidity & Digestion', 'tablet', 'Strip of 15 tablets', 15, 160, 1, 0],
  ['Pantoprazole 40mg Tablet', null, 'Pantoprazole 40mg', 'Generic', 'Acidity & Digestion', 'tablet', 'Strip of 15 tablets', 15, 45, 1, 1],
  ['Pan-D Capsule', 'Pan-D', 'Pantoprazole 40mg + Domperidone 30mg', 'Alkem', 'Acidity & Digestion', 'capsule', 'Strip of 15 capsules', 15, 220, 1, 0],
  ['Omez 20 Capsule', 'Omez', 'Omeprazole 20mg', "Dr. Reddy's", 'Acidity & Digestion', 'capsule', 'Strip of 20 capsules', 20, 65, 1, 0],
  ['Digene Antacid Tablet (Mint)', 'Digene', 'Magnesium Aluminium Silicate + Simethicone', 'Abbott', 'Acidity & Digestion', 'tablet', 'Strip of 15 tablets', 15, 30, 0, 0],
  ['Gelusil MPS Liquid 200ml', 'Gelusil', 'Aluminium Hydroxide + Magnesium Hydroxide + Simethicone', 'Pfizer', 'Acidity & Digestion', 'syrup', 'Bottle of 200ml', null, 125, 0, 0],
  ['Ondem 4 Tablet', 'Ondem', 'Ondansetron 4mg', 'Alkem', 'Acidity & Digestion', 'tablet', 'Strip of 10 tablets', 10, 60, 1, 0],
  ['Cyclopam Tablet', 'Cyclopam', 'Dicyclomine 20mg + Paracetamol 325mg', 'Indoco', 'Acidity & Digestion', 'tablet', 'Strip of 10 tablets', 10, 45, 1, 0],
  ['Electral ORS Powder 21.8g', 'Electral', 'Oral Rehydration Salts', 'FDC', 'Acidity & Digestion', 'sachet', 'Sachet of 21.8g', null, 22, 0, 0],

  ['Cetzine 10mg Tablet', 'Cetzine', 'Cetirizine 10mg', 'Haleon', 'Allergy, Cold & Cough', 'tablet', 'Strip of 10 tablets', 10, 20, 0, 0],
  ['Okacet 10mg Tablet', 'Okacet', 'Cetirizine 10mg', 'Cipla', 'Allergy, Cold & Cough', 'tablet', 'Strip of 10 tablets', 10, 18, 0, 0],
  ['Allegra 120mg Tablet', 'Allegra', 'Fexofenadine 120mg', 'Sanofi', 'Allergy, Cold & Cough', 'tablet', 'Strip of 10 tablets', 10, 210, 0, 0],
  ['Montair LC Tablet', 'Montair LC', 'Montelukast 10mg + Levocetirizine 5mg', 'Cipla', 'Allergy, Cold & Cough', 'tablet', 'Strip of 15 tablets', 15, 290, 1, 0],
  ['Montelukast 10mg + Levocetirizine 5mg Tablet', null, 'Montelukast 10mg + Levocetirizine 5mg', 'Generic', 'Allergy, Cold & Cough', 'tablet', 'Strip of 15 tablets', 15, 95, 1, 1],
  ['Sinarest Tablet', 'Sinarest', 'Paracetamol + Phenylephrine + Chlorpheniramine', 'Centaur', 'Allergy, Cold & Cough', 'tablet', 'Strip of 10 tablets', 10, 60, 0, 0],
  ['Ascoril LS Syrup 100ml', 'Ascoril LS', 'Ambroxol + Levosalbutamol + Guaifenesin', 'Glenmark', 'Allergy, Cold & Cough', 'syrup', 'Bottle of 100ml', null, 118, 1, 0],
  ['Benadryl Cough Formula Syrup 150ml', 'Benadryl', 'Diphenhydramine + Ammonium Chloride', 'Kenvue', 'Allergy, Cold & Cough', 'syrup', 'Bottle of 150ml', null, 150, 0, 0],
  ['Vicks VapoRub 50ml', 'Vicks VapoRub', 'Menthol + Camphor + Eucalyptus Oil', 'P&G', 'Allergy, Cold & Cough', 'balm', 'Jar of 50ml', null, 165, 0, 0],

  ['Glycomet 500 SR Tablet', 'Glycomet', 'Metformin 500mg', 'USV', 'Diabetes', 'tablet', 'Strip of 20 tablets', 20, 32, 1, 0],
  ['Metformin 500mg Tablet', null, 'Metformin 500mg', 'Generic', 'Diabetes', 'tablet', 'Strip of 20 tablets', 20, 12, 1, 1],
  ['Janumet 50/500 Tablet', 'Janumet', 'Sitagliptin 50mg + Metformin 500mg', 'MSD', 'Diabetes', 'tablet', 'Strip of 15 tablets', 15, 520, 1, 0],
  ['Accu-Chek Active Test Strips (50)', 'Accu-Chek', 'Blood Glucose Test Strips', 'Roche', 'Diabetes', 'device', 'Box of 50 strips', null, 1150, 0, 0],

  ['Telma 40 Tablet', 'Telma', 'Telmisartan 40mg', 'Glenmark', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 230, 1, 0],
  ['Telmisartan 40mg Tablet', null, 'Telmisartan 40mg', 'Generic', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 40, 1, 1],
  ['Amlong 5 Tablet', 'Amlong', 'Amlodipine 5mg', 'Micro Labs', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 50, 1, 0],
  ['Ecosprin 75 Tablet', 'Ecosprin', 'Aspirin 75mg', 'USV', 'Heart & BP', 'tablet', 'Strip of 14 tablets', 14, 6, 1, 0],
  ['Atorva 10 Tablet', 'Atorva', 'Atorvastatin 10mg', 'Zydus', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 110, 1, 0],
  ['Atorvastatin 10mg Tablet', null, 'Atorvastatin 10mg', 'Generic', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 28, 1, 1],
  ['Rosuvas 10 Tablet', 'Rosuvas', 'Rosuvastatin 10mg', 'Sun Pharma', 'Heart & BP', 'tablet', 'Strip of 15 tablets', 15, 270, 1, 0],

  ['Thyronorm 50mcg Tablet', 'Thyronorm', 'Thyroxine 50mcg', 'Abbott', 'Thyroid', 'tablet', 'Bottle of 120 tablets', 120, 190, 1, 0],
  ['Thyroxine 50mcg Tablet', null, 'Thyroxine 50mcg', 'Generic', 'Thyroid', 'tablet', 'Bottle of 100 tablets', 100, 95, 1, 1],

  ['Shelcal 500 Tablet', 'Shelcal', 'Calcium 500mg + Vitamin D3 250IU', 'Torrent', 'Vitamins & Supplements', 'tablet', 'Strip of 15 tablets', 15, 120, 0, 0],
  ['Becosules Capsule', 'Becosules', 'Vitamin B Complex + Vitamin C', 'Pfizer', 'Vitamins & Supplements', 'capsule', 'Strip of 20 capsules', 20, 52, 0, 0],
  ['Limcee 500mg Chewable Tablet', 'Limcee', 'Vitamin C 500mg', 'Abbott', 'Vitamins & Supplements', 'tablet', 'Strip of 15 tablets', 15, 25, 0, 0],
  ['Zincovit Tablet', 'Zincovit', 'Multivitamin + Zinc', 'Apex', 'Vitamins & Supplements', 'tablet', 'Strip of 15 tablets', 15, 110, 0, 0],
  ['Neurobion Forte Tablet', 'Neurobion Forte', 'Vitamin B1 + B6 + B12', 'P&G Health', 'Vitamins & Supplements', 'tablet', 'Strip of 30 tablets', 30, 40, 0, 0],
  ['Evion 400 Capsule', 'Evion', 'Vitamin E 400mg', 'P&G Health', 'Vitamins & Supplements', 'capsule', 'Strip of 10 capsules', 10, 35, 0, 0],

  ['Betadine 5% Ointment 20g', 'Betadine', 'Povidone Iodine 5%', 'Win-Medicare', 'First Aid', 'ointment', 'Tube of 20g', null, 130, 0, 0],
  ['Dettol Antiseptic Liquid 250ml', 'Dettol', 'Chloroxylenol', 'Reckitt', 'First Aid', 'liquid', 'Bottle of 250ml', null, 140, 0, 0],
  ['Band-Aid Washproof Strips (20)', 'Band-Aid', 'Adhesive Bandage', 'Kenvue', 'First Aid', 'other', 'Pack of 20', null, 60, 0, 0],
  ['Crepe Bandage 10cm', null, 'Crepe Bandage', 'Generic', 'First Aid', 'other', '1 roll', null, 95, 0, 1],

  ['Digital Thermometer', null, 'Digital Thermometer', 'Dr. Morepen', 'Devices & Essentials', 'device', '1 unit', null, 250, 0, 0],
  ['3-Ply Surgical Face Mask (50)', null, 'Surgical Face Mask', 'Generic', 'Devices & Essentials', 'other', 'Box of 50', null, 199, 0, 1],
  ['Hand Sanitizer 500ml', null, 'Alcohol-based Hand Rub', 'Generic', 'Devices & Essentials', 'liquid', 'Bottle of 500ml', null, 250, 0, 1],
];

// [name, address, area, pincode, lat, lng, open, close, rating, rating_count, prep_mins, kind]
const STORES = [
  ['Shree Ganesh Medical', 'Shop 4, Karve Road, near Nal Stop', 'Kothrud', '411038', 18.5072, 73.8125, '08:00', '23:00', 4.4, 812, 8, 'regular'],
  ['Apna Chemist & Druggist', '12, FC Road, opp. Goodluck Cafe', 'Shivajinagar', '411004', 18.5236, 73.8412, '08:30', '22:30', 4.2, 540, 10, 'regular'],
  ['LifeCare Pharmacy', 'Ground Floor, Baner Road, near Balewadi Phata', 'Baner', '411045', 18.5612, 73.7889, '08:00', '22:00', 4.5, 1203, 9, 'regular'],
  ['Aundh Medicos', 'ITI Road, opp. Bremen Chowk', 'Aundh', '411007', 18.5588, 73.8082, '09:00', '22:00', 4.1, 318, 12, 'regular'],
  ['Wellness Plus Pharmacy', 'Shop 2, Nagar Road, near Phoenix Mall', 'Viman Nagar', '411014', 18.5662, 73.9168, '08:00', '23:00', 4.3, 967, 9, 'regular'],
  ['Sai Krupa Medical & General Stores', 'Magarpatta Road, near Gadital', 'Hadapsar', '411028', 18.5021, 73.9302, '08:00', '22:00', 4.0, 276, 11, 'regular'],
  ['Wakad Health Mart', 'Dange Chowk Road, near Bhumkar Chowk', 'Wakad', '411057', 18.5979, 73.7702, '08:00', '22:30', 4.3, 654, 10, 'regular'],
  ['Deccan Medical Hall', 'Jangli Maharaj Road, near Deccan Bus Stop', 'Deccan', '411004', 18.5179, 73.8425, '07:30', '23:00', 4.6, 1544, 7, 'regular'],
  ['Sanjeevani Generic Medicines', 'Lane 5, Koregaon Park', 'Koregaon Park', '411001', 18.5378, 73.8925, '09:00', '21:00', 4.4, 433, 10, 'generic'],
  ['24x7 CarePoint Pharmacy', 'EON IT Park Road, Kharadi', 'Kharadi', '411014', 18.5523, 73.9405, '00:00', '23:59', 4.2, 1088, 8, '24x7'],
];

// Small deterministic PRNG so every reseed gives the same prices
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEMO_CUSTOMER = { name: 'Demo Customer', phone: '9999999999' };
export const DEMO_OWNER = { name: 'Demo Pharmacy Owner', phone: '9876500000' };

export function seedIfEmpty() {
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM medicines').get();
  if (n > 0) return false;

  tx(() => {
    db.prepare("INSERT INTO users (name, phone, role, address) VALUES (?, ?, 'customer', ?)").run(
      DEMO_CUSTOMER.name,
      DEMO_CUSTOMER.phone,
      'Flat 302, Sunshine Apartments, Model Colony, Shivajinagar, Pune 411016'
    );
    const ownerId = db
      .prepare("INSERT INTO users (name, phone, role) VALUES (?, ?, 'store_owner')")
      .run(DEMO_OWNER.name, DEMO_OWNER.phone).lastInsertRowid;

    const insMed = db.prepare(`INSERT INTO medicines
      (name, brand, generic_name, manufacturer, category, form, pack_size, pack_units, mrp, rx_required, is_generic)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const medIds = MEDICINES.map((m) => ({ id: Number(insMed.run(...m).lastInsertRowid), mrp: m[8], generic: m[10] }));

    const insStore = db.prepare(`INSERT INTO stores
      (owner_id, name, address, area, pincode, phone, license_no, lat, lng, open_time, close_time, rating, rating_count, prep_mins)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const insInv = db.prepare('INSERT INTO inventory (store_id, medicine_id, price, stock) VALUES (?, ?, ?, ?)');

    STORES.forEach((s, i) => {
      const [name, address, area, pincode, lat, lng, open, close, rating, rc, prep, kind] = s;
      const storeId = insStore.run(
        ownerId, name, address, area, pincode, `020-2${String(5500000 + i * 1371).slice(0, 7)}`,
        `MH-PUN-${20410 + i * 7}`, lat, lng, open, close, rating, rc, prep
      ).lastInsertRowid;

      const rand = mulberry32(1000 + i * 97);
      for (const med of medIds) {
        // generic stores stock all generics and fewer brands; others stock ~80% of the catalog
        const carryChance = kind === 'generic' ? (med.generic ? 1 : 0.45) : 0.8;
        if (rand() > carryChance) continue;
        const maxDiscount = kind === 'generic' ? 0.25 : 0.2;
        const discount = rand() * maxDiscount;
        const price = Math.max(1, Math.round(med.mrp * (1 - discount) * 2) / 2);
        const stock = rand() < 0.06 ? 0 : Math.floor(5 + rand() * 120);
        insInv.run(storeId, med.id, price, stock);
      }
    });
  });
  return true;
}
