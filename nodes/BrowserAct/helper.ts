import type { IDataObject, IExecuteFunctions, ILoadOptionsFunctions } from 'n8n-workflow';

export const BASE_URL = 'https://api.browseract.com';

export const BASE_URL_VERSION = '/v3/bots';

const COMMON_HEADERS = Object.freeze({ 'api-channel-ak': 'n8nak' });

export const BROWSER_ACT_API = 'browserActApi';

export const getApiUrl = (endpoint: string) => {
	const apiRoot = BASE_URL + BASE_URL_VERSION;
	if (!endpoint || endpoint === '/') return apiRoot;

	return apiRoot + (endpoint.startsWith('/') ? endpoint : `/${endpoint}`);
};

export const TASK_TYPE = Object.freeze({
	TEMPLATE: 'TEMPLATE',
	WORKFLOW: 'WORKFLOW',
});

export const TASK_TYPE_DEFAULT_VALUE = TASK_TYPE.TEMPLATE;

// 23 hours
export const QUERY_LIMIT = 16560;
export const QUERY_DELAY = 5000;

type RequestContext = ILoadOptionsFunctions | IExecuteFunctions;

export async function browserActRequest(
	context: RequestContext,
	{
		method,
		endpoint,
		body,
		qs,
	}: {
		method: 'GET' | 'POST' | 'PUT' | 'DELETE';
		endpoint: string;
		body?: unknown;
		qs?: IDataObject;
	},
) {
	return context.helpers.httpRequestWithAuthentication.call(context, BROWSER_ACT_API, {
		method,
		url: getApiUrl(endpoint),
		headers: { ...COMMON_HEADERS },
		body,
		qs,
		json: true,
	});
}

export async function getAllPages(context: RequestContext, endpoint: string, limit: number) {
	const items: unknown[] = [];
	let page = 1;
	let totalPages = 1;

	do {
		const response = await browserActRequest(context, {
			method: 'GET',
			endpoint,
			qs: { page, limit },
		});
		items.push(...(response?.items || []));
		totalPages = Math.max(Number(response?.total_pages) || 1, 1);
		page += 1;
	} while (page <= totalPages);

	return items;
}

export const encodePathSegment = (value: unknown) => encodeURIComponent(String(value));

export function isTemplateTask(type: string) {
	return type === TASK_TYPE.TEMPLATE;
}

export const isTerminalStatus = (status: unknown) =>
	['finished', 'canceled', 'failed'].includes(String(status));
