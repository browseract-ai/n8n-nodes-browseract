import type { INodePropertyOptions, ResourceMapperField } from 'n8n-workflow';

const ENUM_CHOICE_PREFIX = '__browseract_enum_';
const STABLE_ENUM_CHOICE_PREFIX = `${ENUM_CHOICE_PREFIX}v1_`;

type JsonSchemaType = 'array' | 'boolean' | 'integer' | 'null' | 'number' | 'object' | 'string';

export interface JsonSchema {
	type?: JsonSchemaType | JsonSchemaType[];
	title?: string;
	description?: string;
	format?: string;
	enum?: unknown[];
	default?: unknown;
	properties?: Record<string, JsonSchema>;
	required?: string[];
	additionalProperties?: boolean | JsonSchema;
	minimum?: number;
	maximum?: number;
	exclusiveMinimum?: boolean | number;
	exclusiveMaximum?: boolean | number;
	minLength?: number;
	maxLength?: number;
	pattern?: string;
	minItems?: number;
	maxItems?: number;
}

interface WorkflowConfig {
	mappingMode?: string;
	value?: Record<string, unknown> | null;
}

type BrowserActResourceMapperField = ResourceMapperField & {
	description?: string;
	defaultValue?: string | number | boolean | null;
};

const hasOwn = (object: object, key: PropertyKey) =>
	Object.prototype.hasOwnProperty.call(object, key);

const hasSchemaDefault = (schema: JsonSchema) => hasOwn(schema, 'default');

const valuesEqual = (left: unknown, right: unknown): boolean => {
	if (Object.is(left, right)) return true;
	if (Array.isArray(left) || Array.isArray(right)) {
		return (
			Array.isArray(left) &&
			Array.isArray(right) &&
			left.length === right.length &&
			left.every((value, index) => valuesEqual(value, right[index]))
		);
	}
	if (left && right && typeof left === 'object' && typeof right === 'object') {
		const leftObject = left as Record<string, unknown>;
		const rightObject = right as Record<string, unknown>;
		const leftKeys = Object.keys(leftObject);
		return (
			leftKeys.length === Object.keys(rightObject).length &&
			leftKeys.every(
				(key) => hasOwn(rightObject, key) && valuesEqual(leftObject[key], rightObject[key]),
			)
		);
	}

	return false;
};

const getValueSchemaType = (value: unknown): JsonSchemaType | undefined => {
	if (value === null) return 'null';
	if (Array.isArray(value)) return 'array';
	if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
	if (['string', 'boolean', 'object'].includes(typeof value)) {
		return typeof value as 'boolean' | 'object' | 'string';
	}

	return undefined;
};

const getSchemaTypes = (schema: JsonSchema): JsonSchemaType[] => {
	const declaredTypes = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];

	if (declaredTypes.length > 0) return [...new Set(declaredTypes)];

	if (Array.isArray(schema.enum) && schema.enum.length > 0) {
		return [...new Set(schema.enum.map(getValueSchemaType).filter(Boolean))] as JsonSchemaType[];
	}

	return [];
};

const formatDisplayValue = (value: unknown) => {
	if (value === '') return '""';
	if (typeof value === 'string') return value;

	return JSON.stringify(value) ?? String(value);
};

const getEnumChoiceToken = (value: unknown) =>
	`${STABLE_ENUM_CHOICE_PREFIX}${encodeURIComponent(JSON.stringify(value) ?? 'null')}`;

const getEnumOptions = (schema: JsonSchema): INodePropertyOptions[] | undefined => {
	if (!Array.isArray(schema.enum) || schema.enum.length === 0) return undefined;

	return schema.enum.map((value) => ({
		name: formatDisplayValue(value),
		value: getEnumChoiceToken(value),
	}));
};

const getResourceMapperDefaultValue = (
	schema: JsonSchema,
): BrowserActResourceMapperField['defaultValue'] | undefined => {
	if (!hasSchemaDefault(schema)) return undefined;

	if (Array.isArray(schema.enum) && schema.enum.length > 0) {
		return getEnumChoiceToken(schema.default);
	}

	if (
		Array.isArray(schema.default) ||
		(schema.default !== null && typeof schema.default === 'object')
	) {
		return JSON.stringify(schema.default);
	}

	if (
		schema.default === null ||
		['string', 'number', 'boolean'].includes(typeof schema.default)
	) {
		return schema.default as string | number | boolean | null;
	}

	return undefined;
};

const getFieldType = (schema: JsonSchema): ResourceMapperField['type'] => {
	if (Array.isArray(schema.enum) && schema.enum.length > 0) return 'options';

	const nonNullTypes = getSchemaTypes(schema).filter((type) => type !== 'null');
	if (nonNullTypes.length !== 1) return 'string';

	const [schemaType] = nonNullTypes;
	if (schemaType === 'integer' || schemaType === 'number') return 'number';
	if (schemaType === 'boolean' || schemaType === 'array' || schemaType === 'object') {
		return schemaType;
	}
	if (schemaType === 'string' && ['date', 'date-time'].includes(schema.format || '')) {
		return 'dateTime';
	}

	return 'string';
};

export const getInputPropertyEntries = (inputSchema: JsonSchema = {}) => {
	const properties = { ...(inputSchema.properties || {}) };
	const fallbackSchema =
		inputSchema.additionalProperties && typeof inputSchema.additionalProperties === 'object'
			? inputSchema.additionalProperties
			: {};

	for (const name of inputSchema.required || []) {
		if (!hasOwn(properties, name)) properties[name] = fallbackSchema;
	}

	return Object.entries(properties);
};

export const buildResourceMapperFields = (
	inputSchema: JsonSchema = {},
): BrowserActResourceMapperField[] => {
	const requiredFields = new Set(inputSchema.required || []);

	return getInputPropertyEntries(inputSchema).map(([name, schema]) => {
		const required = requiredFields.has(name) && !hasSchemaDefault(schema);
		const field: BrowserActResourceMapperField = {
			id: `input-${name}`,
			displayName: required ? `* ${schema.title || name}` : schema.title || name,
			type: getFieldType(schema),
			display: true,
			defaultMatch: true,
			required,
		};
		const options = getEnumOptions(schema);
		if (options) field.options = options;
		const defaultValue = getResourceMapperDefaultValue(schema);
		if (defaultValue !== undefined) field.defaultValue = defaultValue;

		if (schema.description) field.description = schema.description;

		return field;
	});
};

const valueMatchesSchemaType = (value: unknown, type: JsonSchemaType) => {
	if (type === 'null') return value === null;
	if (type === 'array') return Array.isArray(value);
	if (type === 'object')
		return value !== null && typeof value === 'object' && !Array.isArray(value);
	if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
	if (type === 'number') return typeof value === 'number' && Number.isFinite(value);

	return typeof value === type;
};

const normalizeInputValue = (name: string, value: unknown, schema: JsonSchema) => {
	if (
		Array.isArray(schema.enum) &&
		schema.enum.some((allowedValue) => valuesEqual(allowedValue, value))
	) {
		return value;
	}

	if (
		typeof value === 'string' &&
		value.startsWith(ENUM_CHOICE_PREFIX) &&
		Array.isArray(schema.enum)
	) {
		if (value.startsWith(STABLE_ENUM_CHOICE_PREFIX)) {
			try {
				const decodedValue: unknown = JSON.parse(
					decodeURIComponent(value.slice(STABLE_ENUM_CHOICE_PREFIX.length)),
				);
				if (schema.enum.some((allowedValue) => valuesEqual(allowedValue, decodedValue))) {
					return decodedValue;
				}
			} catch {
				// Leave invalid or stale choices unchanged so enum validation reports the mismatch.
			}
		}

		const choiceIndex = Number(value.slice(ENUM_CHOICE_PREFIX.length));
		if (Number.isInteger(choiceIndex) && choiceIndex in schema.enum) {
			return schema.enum[choiceIndex];
		}
	}

	const schemaTypes = getSchemaTypes(schema);
	if (schemaTypes.length === 0 || schemaTypes.some((type) => valueMatchesSchemaType(value, type))) {
		return value;
	}
	if (typeof value !== 'string') return value;

	for (const type of ['integer', 'number', 'boolean', 'null', 'array', 'object'] as const) {
		if (!schemaTypes.includes(type)) continue;

		if (type === 'boolean') {
			if (value === 'true' || value === '1') return true;
			if (value === 'false' || value === '0') return false;
		}
		if (type === 'integer' || type === 'number') {
			if (value.trim() === '') continue;
			const parsedValue = Number(value);
			if (Number.isFinite(parsedValue) && (type !== 'integer' || Number.isInteger(parsedValue))) {
				return parsedValue;
			}
		}
		if (type === 'null' && value === 'null') return null;
		if (type === 'array' || type === 'object') {
			try {
				const parsedValue: unknown = JSON.parse(value);
				if (valueMatchesSchemaType(parsedValue, type)) return parsedValue;
			} catch {
				// Try the remaining allowed schema types before reporting one error.
			}
		}
	}

	throw new Error(`${name} must be one of these types: ${schemaTypes.join(', ')}.`);
};

const validateInputValue = (name: string, value: unknown, schema: JsonSchema) => {
	if (
		Array.isArray(schema.enum) &&
		!schema.enum.some((allowedValue) => valuesEqual(allowedValue, value))
	) {
		throw new Error(`${name} must be one of: ${schema.enum.map(formatDisplayValue).join(', ')}.`);
	}

	const schemaTypes = getSchemaTypes(schema);
	if (schemaTypes.length > 0 && !schemaTypes.some((type) => valueMatchesSchemaType(value, type))) {
		throw new Error(`${name} must be one of these types: ${schemaTypes.join(', ')}.`);
	}

	if (typeof value === 'number' && Number.isFinite(value)) {
		if (schema.minimum !== undefined && value < schema.minimum) {
			throw new Error(`${name} must be at least ${schema.minimum}.`);
		}
		if (schema.maximum !== undefined && value > schema.maximum) {
			throw new Error(`${name} must be at most ${schema.maximum}.`);
		}

		const exclusiveMinimum =
			typeof schema.exclusiveMinimum === 'number'
				? schema.exclusiveMinimum
				: schema.exclusiveMinimum === true
					? schema.minimum
					: undefined;
		const exclusiveMaximum =
			typeof schema.exclusiveMaximum === 'number'
				? schema.exclusiveMaximum
				: schema.exclusiveMaximum === true
					? schema.maximum
					: undefined;
		if (exclusiveMinimum !== undefined && value <= exclusiveMinimum) {
			throw new Error(`${name} must be greater than ${exclusiveMinimum}.`);
		}
		if (exclusiveMaximum !== undefined && value >= exclusiveMaximum) {
			throw new Error(`${name} must be less than ${exclusiveMaximum}.`);
		}
	}

	if (typeof value === 'string') {
		const length = [...value].length;
		if (schema.minLength !== undefined && length < schema.minLength) {
			throw new Error(`${name} must contain at least ${schema.minLength} characters.`);
		}
		if (schema.maxLength !== undefined && length > schema.maxLength) {
			throw new Error(`${name} must contain at most ${schema.maxLength} characters.`);
		}
		if (schema.pattern) {
			let pattern: RegExp;
			try {
				pattern = new RegExp(schema.pattern);
			} catch (error) {
				throw new Error(`Invalid input schema pattern for ${name}: ${(error as Error).message}`);
			}
			if (!pattern.test(value)) throw new Error(`${name} must match pattern ${schema.pattern}.`);
		}
	}

	if (Array.isArray(value)) {
		if (schema.minItems !== undefined && value.length < schema.minItems) {
			throw new Error(`${name} must contain at least ${schema.minItems} items.`);
		}
		if (schema.maxItems !== undefined && value.length > schema.maxItems) {
			throw new Error(`${name} must contain at most ${schema.maxItems} items.`);
		}
	}

	return value;
};

export const buildRunInput = (
	workflowConfig: WorkflowConfig | null | undefined,
	inputSchema: JsonSchema = {},
) => {
	const values = workflowConfig?.value || {};
	const input: Record<string, unknown> = {};
	const missingFields: string[] = [];
	const requiredFields = new Set(inputSchema.required || []);
	const applySchemaDefaults = workflowConfig?.mappingMode !== 'defineBelow';

	for (const [name, schema] of getInputPropertyEntries(inputSchema)) {
		const key = `input-${name}`;
		const rawValue = values[key];
		const hasProvidedValue =
			hasOwn(values, key) && rawValue !== undefined && (!applySchemaDefaults || rawValue !== '');

		if (hasProvidedValue) {
			input[name] = validateInputValue(name, normalizeInputValue(name, rawValue, schema), schema);
		} else if (applySchemaDefaults && hasSchemaDefault(schema)) {
			input[name] = validateInputValue(
				name,
				normalizeInputValue(name, schema.default, schema),
				schema,
			);
		} else if (requiredFields.has(name)) {
			missingFields.push(name);
		}
	}

	if (missingFields.length > 0) {
		throw new Error(`Please fill in the required fields: ${missingFields.join(', ')}`);
	}

	return input;
};
