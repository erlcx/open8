import type { BuiltInDatasetKind, FieldType, FirstClassRecordType } from "@openten8/types";

/**
 * The curated, opt-in starter template library. Real, versioned seed content in
 * code — applying a template seeds editable field definitions, dataset entries,
 * and auto-fill mappings the owner can then customize or remove. Templates are a
 * starting point, never a lock; starting from empty stays available.
 *
 * Three categories:
 * - `record_fields` — a starter field set for a first-class record type.
 * - `license_type`  — a new owner-defined license type plus its fields.
 * - `dataset`       — entries seeded into a built-in dataset (penal code / 10-codes).
 *
 * Field keys are explicit and stable so re-applying skips anything already
 * present rather than duplicating or overwriting it.
 */

/** A field within a template. Mirrors a `record_field_definition` minus engine bookkeeping. */
export interface TemplateField {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  helpText?: string;
  /** Type-specific config for non-lookup fields (select options, currency, …). */
  config?: Record<string, unknown>;
  /**
   * Lookup binding by dataset *kind* (the concrete dataset id is
   * resolved at apply time). Auto-fill rules map dataset-entry field keys onto this
   * record type's field keys; incompatible/absent targets are dropped on apply.
   */
  lookup?: { datasetKind: BuiltInDatasetKind; autoFill?: { from: string; to: string }[] };
}

interface BaseTemplate {
  /** Stable template id used in the apply URL. */
  key: string;
  version: number;
  name: string;
  description: string;
}

export interface RecordFieldsTemplate extends BaseTemplate {
  category: "record_fields";
  recordType: FirstClassRecordType;
  fields: TemplateField[];
}

export interface LicenseTypeTemplate extends BaseTemplate {
  category: "license_type";
  /** Description applied to the created license type. */
  licenseDescription: string | null;
  fields: TemplateField[];
}

export interface DatasetTemplate extends BaseTemplate {
  category: "dataset";
  datasetKind: BuiltInDatasetKind;
  /** The entry field key used to skip rows already present (idempotent apply). */
  dedupeKey: string;
  /** Entry rows keyed by the dataset's field-definition keys. */
  entries: Record<string, unknown>[];
}

export type Template = RecordFieldsTemplate | LicenseTypeTemplate | DatasetTemplate;
export type TemplateCategory = Template["category"];

// --- record-type field schemas ---------------------------------------------

const RECORD_FIELD_TEMPLATES: RecordFieldsTemplate[] = [
  {
    category: "record_fields",
    key: "character-standard",
    // v2: phone/height carry a format, and the free-text fields carry lengths.
    version: 2,
    name: "Standard character",
    description: "Common identity fields for a civilian character — DOB, contact, and description.",
    recordType: "character",
    fields: [
      { key: "date_of_birth", label: "Date of birth", type: "date", required: true },
      {
        key: "gender",
        label: "Gender",
        type: "select",
        config: {
          options: [
            { value: "male", label: "Male" },
            { value: "female", label: "Female" },
            { value: "non_binary", label: "Non-binary" },
            { value: "undisclosed", label: "Undisclosed" }
          ],
          multiple: false
        }
      },
      {
        key: "address",
        label: "Home address",
        type: "text",
        helpText: "Street address in Liberty County.",
        config: { maxLength: 120 }
      },
      {
        key: "phone_number",
        label: "Phone number",
        type: "text",
        config: { format: "phone", maxLength: 20 }
      },
      { key: "occupation", label: "Occupation", type: "text", config: { maxLength: 80 } },
      {
        key: "height",
        label: "Height",
        type: "text",
        helpText: "e.g. 5'11\"",
        config: { format: "height", maxLength: 10 }
      },
      { key: "weight", label: "Weight (lbs)", type: "number", config: { integer: true, min: 0 } },
      { key: "notes", label: "Notes", type: "text", config: { multiline: true } }
    ]
  },
  {
    category: "record_fields",
    key: "vehicle-standard",
    version: 1,
    name: "Standard vehicle",
    description: "Make, model, and registration details for a registered vehicle.",
    recordType: "vehicle",
    fields: [
      { key: "make", label: "Make", type: "text", required: true },
      { key: "model", label: "Model", type: "text", required: true },
      { key: "color", label: "Color", type: "text" },
      { key: "year", label: "Year", type: "number", config: { integer: true, min: 1900, max: 2100 } },
      {
        key: "registration_status",
        label: "Registration status",
        type: "select",
        config: {
          options: [
            { value: "registered", label: "Registered" },
            { value: "expired", label: "Expired" },
            { value: "unregistered", label: "Unregistered" },
            { value: "stolen", label: "Reported stolen" }
          ],
          multiple: false
        }
      },
      { key: "insured", label: "Insured", type: "boolean" },
      { key: "vin", label: "VIN", type: "text", helpText: "Vehicle identification number." }
    ]
  },
  {
    category: "record_fields",
    key: "citation-standard",
    version: 1,
    name: "Standard citation",
    description: "A penal-code lookup that auto-fills the charge and fine, plus location and notes.",
    recordType: "citation",
    fields: [
      { key: "charge", label: "Charge", type: "text", required: true },
      { key: "fine", label: "Fine", type: "money", config: { currency: "USD" } },
      { key: "location", label: "Location", type: "text" },
      { key: "notes", label: "Notes", type: "text", config: { multiline: true } },
      { key: "court_date", label: "Court date", type: "date" },
      {
        key: "offense",
        label: "Offense",
        type: "lookup",
        helpText: "Pick a penal code to auto-fill the charge and fine.",
        lookup: {
          datasetKind: "penal_code",
          autoFill: [
            { from: "title", to: "charge" },
            { from: "fine", to: "fine" }
          ]
        }
      }
    ]
  },
  {
    category: "record_fields",
    key: "warrant-standard",
    version: 1,
    name: "Standard warrant",
    description: "Warrant type, charges, issuing judge, and expiry — with a penal-code lookup.",
    recordType: "warrant",
    fields: [
      {
        key: "warrant_type",
        label: "Warrant type",
        type: "select",
        required: true,
        config: {
          options: [
            { value: "arrest", label: "Arrest" },
            { value: "search", label: "Search" },
            { value: "bench", label: "Bench" }
          ],
          multiple: false
        }
      },
      { key: "charges", label: "Charges", type: "text", required: true, config: { multiline: true } },
      { key: "issuing_judge", label: "Issuing judge", type: "text" },
      { key: "expires_on", label: "Expires on", type: "date" },
      {
        key: "offense",
        label: "Primary offense",
        type: "lookup",
        helpText: "Pick a penal code to auto-fill the charges.",
        lookup: { datasetKind: "penal_code", autoFill: [{ from: "title", to: "charges" }] }
      }
    ]
  },
  {
    category: "record_fields",
    key: "arrest-standard",
    version: 1,
    name: "Standard arrest",
    description: "Charges, location, mugshot, bail, and narrative for an arrest report.",
    recordType: "arrest",
    fields: [
      { key: "charges", label: "Charges", type: "text", required: true, config: { multiline: true } },
      { key: "location", label: "Location", type: "text" },
      { key: "mugshot", label: "Mugshot", type: "image" },
      { key: "bail_amount", label: "Bail amount", type: "money", config: { currency: "USD" } },
      { key: "narrative", label: "Narrative", type: "text", config: { multiline: true } },
      {
        key: "offense",
        label: "Primary offense",
        type: "lookup",
        helpText: "Pick a penal code to auto-fill the charges.",
        lookup: { datasetKind: "penal_code", autoFill: [{ from: "title", to: "charges" }] }
      }
    ]
  }
];

// --- license types ----------------------------------------------------------

const LICENSE_TYPE_TEMPLATES: LicenseTypeTemplate[] = [
  {
    category: "license_type",
    key: "license-driver",
    version: 1,
    name: "Driver's License",
    description: "Standard license to operate a motor vehicle, with class and endorsements.",
    licenseDescription: "Standard license to operate a motor vehicle.",
    fields: [
      {
        key: "license_class",
        label: "Class",
        type: "select",
        required: true,
        config: {
          options: [
            { value: "c", label: "Class C — Passenger" },
            { value: "m", label: "Class M — Motorcycle" },
            { value: "b", label: "Class B — Large trucks" },
            { value: "a", label: "Class A — Commercial" }
          ],
          multiple: false
        }
      },
      {
        key: "endorsements",
        label: "Endorsements",
        type: "select",
        config: {
          options: [
            { value: "motorcycle", label: "Motorcycle" },
            { value: "cdl", label: "Commercial (CDL)" },
            { value: "hazmat", label: "Hazmat" },
            { value: "passenger", label: "Passenger transport" }
          ],
          multiple: true
        }
      },
      { key: "restrictions", label: "Restrictions", type: "text", helpText: "e.g. corrective lenses." }
    ]
  },
  {
    category: "license_type",
    key: "license-ccw",
    version: 1,
    name: "CCW Permit",
    description: "Concealed carry weapon permit, with permitted weapon types and training.",
    licenseDescription: "Permit to carry a concealed weapon.",
    fields: [
      { key: "permit_number", label: "Permit number", type: "text", required: true },
      {
        key: "weapon_types",
        label: "Permitted weapons",
        type: "select",
        config: {
          options: [
            { value: "handgun", label: "Handgun" },
            { value: "rifle", label: "Rifle" },
            { value: "shotgun", label: "Shotgun" }
          ],
          multiple: true
        }
      },
      { key: "training_completed", label: "Training completed", type: "boolean" },
      { key: "training_date", label: "Training date", type: "date" }
    ]
  },
  {
    category: "license_type",
    key: "license-hunting",
    version: 1,
    name: "Hunting License",
    description: "Permit to hunt game, with season and permitted game types.",
    licenseDescription: "Permit to hunt game within the county.",
    fields: [
      {
        key: "season",
        label: "Season",
        type: "select",
        config: {
          options: [
            { value: "spring", label: "Spring" },
            { value: "fall", label: "Fall" },
            { value: "year_round", label: "Year-round" }
          ],
          multiple: false
        }
      },
      {
        key: "game_types",
        label: "Permitted game",
        type: "select",
        config: {
          options: [
            { value: "deer", label: "Deer" },
            { value: "turkey", label: "Turkey" },
            { value: "waterfowl", label: "Waterfowl" },
            { value: "small_game", label: "Small game" }
          ],
          multiple: true
        }
      },
      { key: "tag_number", label: "Tag number", type: "text" }
    ]
  },
  {
    category: "license_type",
    key: "license-business",
    version: 1,
    name: "Business License",
    description: "Authorization to operate a business, with the registered name and type.",
    licenseDescription: "Authorization to operate a registered business.",
    fields: [
      { key: "business_name", label: "Business name", type: "text", required: true },
      { key: "business_type", label: "Business type", type: "text" },
      { key: "ein", label: "EIN", type: "text", helpText: "Employer identification number." }
    ]
  }
];

// --- reference datasets -----------------------------------------------------

const PENAL_CODE_TEMPLATE: DatasetTemplate = {
  category: "dataset",
  key: "penal-code-common",
  version: 1,
  name: "Common penal code",
  description: "A general-purpose penal code covering common traffic, misdemeanor, and felony offenses.",
  datasetKind: "penal_code",
  dedupeKey: "code",
  entries: [
    { code: "PC 1001", title: "Speeding", description: "Operating a vehicle in excess of the posted speed limit.", fine: 250 },
    { code: "PC 1002", title: "Reckless Driving", description: "Operating a vehicle with willful disregard for the safety of persons or property.", fine: 750 },
    { code: "PC 1003", title: "Running a Red Light", description: "Failure to stop at a steady red traffic signal.", fine: 300 },
    { code: "PC 1004", title: "Failure to Yield to Emergency Vehicle", description: "Failing to pull over for a marked emergency vehicle displaying lights or sirens.", fine: 500 },
    { code: "PC 1005", title: "Driving Without a License", description: "Operating a motor vehicle without a valid driver's license.", fine: 600 },
    { code: "PC 1006", title: "Illegal Parking", description: "Parking a vehicle in violation of posted restrictions.", fine: 150 },
    { code: "PC 2001", title: "Disorderly Conduct", description: "Engaging in disruptive, threatening, or offensive behavior in public.", fine: 400 },
    { code: "PC 2002", title: "Public Intoxication", description: "Being visibly intoxicated to the point of endangerment in a public place.", fine: 350 },
    { code: "PC 2003", title: "Trespassing", description: "Entering or remaining on property without authorization.", fine: 500 },
    { code: "PC 2004", title: "Petty Theft", description: "Theft of property valued under $950.", fine: 800 },
    { code: "PC 2005", title: "Vandalism", description: "Willful destruction or defacement of public or private property.", fine: 700 },
    { code: "PC 2006", title: "Resisting Arrest", description: "Obstructing or resisting a peace officer in the performance of their duties.", fine: 1000 },
    { code: "PC 3001", title: "Assault", description: "Intentionally causing or attempting to cause bodily harm to another person.", fine: 2000 },
    { code: "PC 3002", title: "Grand Theft", description: "Theft of property valued at $950 or more.", fine: 5000 },
    { code: "PC 3003", title: "Grand Theft Auto", description: "Unlawful taking of a motor vehicle belonging to another.", fine: 7500 },
    { code: "PC 3004", title: "Robbery", description: "Taking property from a person by means of force or fear.", fine: 10000 },
    { code: "PC 3005", title: "Burglary", description: "Unlawful entry into a structure with intent to commit a crime.", fine: 8000 },
    { code: "PC 3006", title: "Possession of a Controlled Substance", description: "Unlawful possession of a controlled narcotic substance.", fine: 3000 },
    { code: "PC 3007", title: "Possession of an Illegal Firearm", description: "Possession of an unregistered or prohibited firearm.", fine: 6000 },
    { code: "PC 3008", title: "Evading a Peace Officer", description: "Fleeing or attempting to elude law enforcement in a vehicle.", fine: 5000 },
    { code: "PC 3009", title: "Kidnapping", description: "Unlawful seizure, confinement, or movement of a person against their will.", fine: 15000 },
    { code: "PC 3010", title: "Murder", description: "The unlawful killing of a human being with malice aforethought.", fine: 0 }
  ]
};

const TEN_CODES_TEMPLATE: DatasetTemplate = {
  category: "dataset",
  key: "ten-codes-standard",
  version: 1,
  name: "Standard 10-codes",
  description: "A common set of radio 10-codes for dispatch and units.",
  datasetKind: "ten_codes",
  dedupeKey: "code",
  entries: [
    { code: "10-1", meaning: "Receiving poorly" },
    { code: "10-2", meaning: "Receiving well" },
    { code: "10-3", meaning: "Stop transmitting" },
    { code: "10-4", meaning: "Acknowledged / affirmative" },
    { code: "10-6", meaning: "Busy — stand by" },
    { code: "10-7", meaning: "Out of service" },
    { code: "10-8", meaning: "In service / available" },
    { code: "10-9", meaning: "Repeat / say again" },
    { code: "10-10", meaning: "Off duty" },
    { code: "10-11", meaning: "Traffic stop" },
    { code: "10-13", meaning: "Weather and road conditions" },
    { code: "10-15", meaning: "Prisoner in custody" },
    { code: "10-16", meaning: "Domestic disturbance" },
    { code: "10-20", meaning: "Location" },
    { code: "10-23", meaning: "Arrived on scene" },
    { code: "10-32", meaning: "Person with a weapon" },
    { code: "10-50", meaning: "Vehicle accident" },
    { code: "10-76", meaning: "En route" },
    { code: "10-97", meaning: "Arrived at scene" },
    { code: "10-99", meaning: "Officer in distress — emergency" }
  ]
};

const DATASET_TEMPLATES: DatasetTemplate[] = [PENAL_CODE_TEMPLATE, TEN_CODES_TEMPLATE];

export const TEMPLATES: Template[] = [
  ...RECORD_FIELD_TEMPLATES,
  ...LICENSE_TYPE_TEMPLATES,
  ...DATASET_TEMPLATES
];

export function findTemplate(key: string): Template | undefined {
  return TEMPLATES.find((template) => template.key === key);
}
