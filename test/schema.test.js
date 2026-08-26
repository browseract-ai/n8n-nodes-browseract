const test = require('node:test');
const assert = require('node:assert/strict');

const { BrowserAct } = require('../dist/nodes/BrowserAct/BrowserAct.node');
const { buildResourceMapperFields, buildRunInput } = require('../dist/nodes/BrowserAct/schema');
const { browserActRequest, getApiUrl } = require('../dist/nodes/BrowserAct/helper');

test('node subtitle maps bot source labels while keeping legacy parameter values', () => {
	const description = new BrowserAct().description;
	const resource = description.properties.find((property) => property.name === 'resource');
	const operation = description.properties.find((property) => property.name === 'operation');
	const workflowConfig = description.properties.find(
		(property) => property.name === 'workflowConfig',
	);

	assert.match(description.subtitle, /TEMPLATE.*Run a Bot: Template/);
	assert.match(description.subtitle, /Run a Bot: Bot/);
	assert.equal(resource.options[0].value, 'workflow');
	assert.equal(operation.options[0].value, 'runWorkflow');
	assert.equal(workflowConfig.typeOptions.resourceMapper.addAllFields, true);
	assert.equal(workflowConfig.typeOptions.resourceMapper.allowEmptyValues, true);
});

test('V3 API root URL does not include a trailing slash', () => {
	assert.equal(getApiUrl('/'), 'https://api.browseract.com/v3/bots');
	assert.equal(getApiUrl('/templates'), 'https://api.browseract.com/v3/bots/templates');
});

test('V3 API requests identify the n8n channel', async () => {
	let requestOptions;
	const context = {
		helpers: {
			async httpRequestWithAuthentication(_credentialName, options) {
				requestOptions = options;
				return {};
			},
		},
	};

	await browserActRequest(context, { method: 'GET', endpoint: '/' });

	assert.equal(requestOptions.headers['api-channel-ak'], 'n8nak');
});

test('template proxy region is required and exposes only API regions', async () => {
	const node = new BrowserAct();
	const proxyRegion = node.description.properties.find(
		(property) => property.name === 'proxyRegion',
	);
	const context = {
		helpers: {
			async httpRequestWithAuthentication() {
				return [{ name: 'United States', code: 'US' }];
			},
		},
	};

	const options = await node.methods.loadOptions.getRegionList.call(context);

	assert.equal(proxyRegion.required, true);
	assert.deepEqual(options, [{ name: 'United States', value: 'US' }]);
});

test('V3 JSON Schema fields expose n8n types, enums, and defaults', () => {
	const fields = buildResourceMapperFields({
		type: 'object',
		properties: {
			order_id: { type: 'string', minLength: 3, description: 'BrowserAct order ID.' },
			query: { type: 'string', default: 'browser automation' },
			retries: { type: 'integer', minimum: 1, maximum: 5, default: 3 },
			notify: { type: 'boolean', default: false },
			mode: { enum: ['safe', 'fast'], default: 'safe' },
			options: { type: 'object', default: { speed: 'fast' } },
			tags: { type: 'array', default: ['a', 'b'] },
			note: { type: ['string', 'null'], default: null },
		},
		required: ['order_id', 'retries'],
	});
	const byId = Object.fromEntries(fields.map((field) => [field.id, field]));

	assert.equal(byId['input-order_id'].type, 'string');
	assert.equal(byId['input-order_id'].required, true);
	assert.equal(byId['input-order_id'].description, 'BrowserAct order ID.');
	assert.equal(byId['input-order_id'].defaultValue, undefined);
	assert.equal(byId['input-query'].defaultValue, 'browser automation');
	assert.equal(byId['input-retries'].type, 'number');
	assert.equal(byId['input-retries'].required, false);
	assert.equal(byId['input-retries'].description, undefined);
	assert.equal(byId['input-retries'].defaultValue, 3);
	assert.equal(byId['input-notify'].type, 'boolean');
	assert.equal(byId['input-notify'].defaultValue, false);
	assert.equal(byId['input-mode'].type, 'options');
	assert.equal(byId['input-mode'].defaultValue, '__browseract_enum_v1_%22safe%22');
	assert.deepEqual(byId['input-mode'].options, [
		{ name: 'safe', value: '__browseract_enum_v1_%22safe%22' },
		{ name: 'fast', value: '__browseract_enum_v1_%22fast%22' },
	]);
	assert.equal(byId['input-options'].type, 'object');
	assert.equal(byId['input-options'].defaultValue, '{"speed":"fast"}');
	assert.equal(byId['input-tags'].defaultValue, '["a","b"]');
	assert.equal(byId['input-note'].defaultValue, null);
});

test('saved input-* values remain compatible and become a typed V3 input object', () => {
	const schema = {
		type: 'object',
		properties: {
			order_id: { type: 'string' },
			retries: { type: 'integer', default: 2 },
			notify: { type: 'boolean' },
			mode: { enum: ['safe', 'fast'] },
			options: { type: 'object' },
			tags: { type: 'array' },
		},
		required: ['order_id'],
	};

	assert.deepEqual(
		buildRunInput(
			{
				mappingMode: 'autoMapInputData',
				value: {
					'input-order_id': ' A-100 ',
					'input-notify': 'false',
					'input-mode': '__browseract_enum_1',
					'input-options': '{"speed":"fast"}',
					'input-tags': '["a","b"]',
				},
			},
			schema,
		),
		{
			order_id: ' A-100 ',
			retries: 2,
			notify: false,
			mode: 'fast',
			options: { speed: 'fast' },
			tags: ['a', 'b'],
		},
	);
});

test('manual mapping sends saved form values without hidden schema defaults', () => {
	const schema = {
		type: 'object',
		properties: {
			company_name: { type: 'string', default: 'OpenAI' },
			country: { type: 'string', default: 'US' },
			optional_note: { type: 'string', default: 'fallback' },
		},
		required: ['company_name'],
	};

	assert.deepEqual(
		buildRunInput(
			{
				mappingMode: 'defineBelow',
				value: {
					'input-company_name': '',
					'input-country': 'ZA',
				},
			},
			schema,
		),
		{ company_name: '', country: 'ZA' },
	);
	assert.throws(
		() => buildRunInput({ mappingMode: 'defineBelow', value: {} }, schema),
		/Please fill in the required fields: company_name/,
	);
});

test('automatic mapping replaces a stale manual empty string with the schema default', () => {
	const schema = {
		type: 'object',
		properties: {
			company_name: { type: 'string', default: 'OpenAI', minLength: 1 },
		},
		required: ['company_name'],
	};

	assert.deepEqual(
		buildRunInput(
			{
				mappingMode: 'autoMapInputData',
				value: { 'input-company_name': '' },
			},
			schema,
		),
		{ company_name: 'OpenAI' },
	);
});

test('stable enum choices survive schema reordering', () => {
	assert.deepEqual(
		buildRunInput(
			{ value: { 'input-mode': '__browseract_enum_v1_%22fast%22' } },
			{ type: 'object', properties: { mode: { enum: ['fast', 'safe'] } } },
		),
		{ mode: 'fast' },
	);
});

test('V3 JSON Schema constraints fail before creating a run', () => {
	const schema = {
		type: 'object',
		properties: {
			score: { type: 'number', minimum: 0, maximum: 10 },
			code: { type: 'string', minLength: 3, pattern: '^A+$' },
		},
		required: ['score', 'code'],
	};

	assert.throws(
		() => buildRunInput({ value: { 'input-score': 11, 'input-code': 'AAA' } }, schema),
		/score must be at most 10/,
	);
	assert.throws(
		() => buildRunInput({ value: { 'input-score': 5, 'input-code': 'BBB' } }, schema),
		/code must match pattern/,
	);
});
