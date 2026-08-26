const test = require('node:test');
const assert = require('node:assert/strict');

const { BrowserAct } = require('../dist/nodes/BrowserAct/BrowserAct.node');
const { buildResourceMapperFields, buildRunInput } = require('../dist/nodes/BrowserAct/schema');
const { browserActRequest, getApiUrl } = require('../dist/nodes/BrowserAct/helper');

test('node subtitle maps bot source labels while keeping legacy parameter values', () => {
	const description = new BrowserAct().description;
	const resource = description.properties.find((property) => property.name === 'resource');
	const operation = description.properties.find((property) => property.name === 'operation');

	assert.match(description.subtitle, /TEMPLATE.*Run a Bot: Template/);
	assert.match(description.subtitle, /Run a Bot: Bot/);
	assert.equal(resource.options[0].value, 'workflow');
	assert.equal(operation.options[0].value, 'runWorkflow');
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

test('V3 JSON Schema fields expose n8n types, enums, and defaults', () => {
	const fields = buildResourceMapperFields({
		type: 'object',
		properties: {
			order_id: { type: 'string', minLength: 3, description: 'BrowserAct order ID.' },
			retries: { type: 'integer', minimum: 1, maximum: 5, default: 3 },
			notify: { type: 'boolean' },
			mode: { enum: ['safe', 'fast'], default: 'safe' },
			options: { type: 'object' },
		},
		required: ['order_id', 'retries'],
	});
	const byId = Object.fromEntries(fields.map((field) => [field.id, field]));

	assert.equal(byId['input-order_id'].type, 'string');
	assert.equal(byId['input-order_id'].required, true);
	assert.equal(byId['input-order_id'].description, 'BrowserAct order ID.');
	assert.equal(byId['input-retries'].type, 'number');
	assert.equal(byId['input-retries'].required, false);
	assert.equal(byId['input-retries'].description, undefined);
	assert.equal(byId['input-notify'].type, 'boolean');
	assert.equal(byId['input-mode'].type, 'options');
	assert.deepEqual(byId['input-mode'].options, [
		{ name: 'safe', value: '__browseract_enum_v1_%22safe%22' },
		{ name: 'fast', value: '__browseract_enum_v1_%22fast%22' },
	]);
	assert.equal(byId['input-options'].type, 'object');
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
