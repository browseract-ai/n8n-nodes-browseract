import {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	NodeConnectionType,
	NodeOperationError,
	ResourceMapperFields,
	ResourceMapperTypeOptions,
	sleep,
} from 'n8n-workflow';
import {
	BROWSER_ACT_API,
	browserActRequest,
	encodePathSegment,
	getAllPages,
	isTemplateTask,
	isTerminalStatus,
	QUERY_DELAY,
	QUERY_LIMIT,
	TASK_TYPE,
	TASK_TYPE_DEFAULT_VALUE,
} from './helper';
import { buildResourceMapperFields, buildRunInput, JsonSchema } from './schema';
import { Bot, Region, Template } from './types';

export class BrowserAct implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BrowserAct',
		name: 'browserAct',
		icon: 'file:browseract.svg',
		group: ['action'],
		version: 1,
		subtitle:
			'={{$parameter["type"] === "TEMPLATE" ? "Run a Bot: Template" : "Run a Bot: Bot"}}',
		description: 'browserAct description',
		defaults: {
			name: 'BrowserAct default name',
		},
		inputs: [NodeConnectionType.Main],
		outputs: [NodeConnectionType.Main],
		credentials: [
			{
				displayName: 'BrowserAct API Key',
				name: BROWSER_ACT_API,
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Bot', value: 'workflow' }],
				default: 'workflow',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [{ name: 'Run a Bot', value: 'runWorkflow', action: 'Run a bot' }],
				default: 'runWorkflow',
				displayOptions: {
					show: {
						resource: ['workflow'],
					},
				},
			},
			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-wrong-for-dynamic-options
				displayName: 'Search Bots From',
				name: 'type',
				type: 'options',
				description: 'Choose where to load bots from',
				options: [
					{ name: 'Template Marketplace', value: TASK_TYPE.TEMPLATE },
					{
						name: 'My Bots (With Published Version Only)',
						value: TASK_TYPE.WORKFLOW,
					},
				],
				required: true,
				default: TASK_TYPE_DEFAULT_VALUE,
				displayOptions: {
					show: {
						operation: ['runWorkflow'],
					},
				},
			},
			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-wrong-for-dynamic-options
				displayName: 'Bot',
				name: 'templateId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getTemplateWorkflows' },
				required: true,
				default: '',
				description:
					'Select a bot to run. Choose from the list, or specify an ID using an expression. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: {
					show: {
						operation: ['runWorkflow'],
						type: [TASK_TYPE.TEMPLATE],
					},
				},
			},

			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-wrong-for-dynamic-options
				displayName: 'Bot',
				name: 'workflowId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getWorkflows' },
				required: true,
				default: '',
				description:
					'Select a bot to run. Choose from the list, or specify an ID using an expression. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				displayOptions: {
					show: {
						operation: ['runWorkflow'],
						type: [TASK_TYPE.WORKFLOW],
					},
				},
			},
			{
				displayName: 'Bot Inputs',
				name: 'workflowConfig',
				type: 'resourceMapper',
				noDataExpression: true,
				default: {
					mappingMode: 'defineBelow',
					value: null,
				},
				required: true,
				typeOptions: {
					loadOptionsDependsOn: ['workflowId', 'templateId'],
					resourceMapper: {
						resourceMapperMethod: 'getWorkflowInputs',
						mode: 'update',
						addAllFields: true,
						allowEmptyValues: true,
					} as ResourceMapperTypeOptions & { allowEmptyValues: boolean },
				},
				displayOptions: {
					show: {
						operation: ['runWorkflow'],
					},
				},
			},
			{
				// eslint-disable-next-line n8n-nodes-base/node-param-display-name-wrong-for-dynamic-options
				displayName: 'Proxy Region',
				name: 'proxyRegion',
				type: 'options',
				description:
					'Choose a proxy region. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
				default: '',
				typeOptions: { loadOptionsMethod: 'getRegionList' },
				required: true,
				displayOptions: {
					show: {
						operation: ['runWorkflow'],
						type: [TASK_TYPE.TEMPLATE],
					},
				},
			},
			{
				displayName: 'Timeout',
				name: 'timeout',
				type: 'number',
				required: true,
				default: 3600,
				description: 'Timeout for the run, in seconds (default: 3600)',
			},
		],
	};

	methods = {
		resourceMapping: {
			getWorkflowInputs: async function (
				this: ILoadOptionsFunctions,
			): Promise<ResourceMapperFields> {
				try {
					const type = this.getNodeParameter('type', 0) as string;
					const workflowId = this.getNodeParameter('workflowId', 0) as string;
					const templateId = this.getNodeParameter('templateId', 0) as string;

					if (isTemplateTask(type) && !templateId) {
						throw new NodeOperationError(this.getNode(), 'Please select a template bot!');
					} else if (!isTemplateTask(type) && !workflowId) {
						throw new NodeOperationError(this.getNode(), 'Please select a bot!');
					}

					const response = await browserActRequest(this, {
						method: 'GET',
						endpoint: isTemplateTask(type)
							? `/templates/${encodePathSegment(templateId)}`
							: `/${encodePathSegment(workflowId)}`,
					});

					return {
						fields: buildResourceMapperFields((response?.input_schema || {}) as JsonSchema),
					};
				} catch (error) {
					return { fields: [] };
				}
			},
		},
		loadOptions: {
			async getWorkflows(this: ILoadOptionsFunctions) {
				const bots = (await getAllPages(this, '/', 100)) as Bot[];

				return bots.map((bot) => ({
					name: bot.name,
					value: bot.bot_id,
				}));
			},
			async getTemplateWorkflows(this: ILoadOptionsFunctions) {
				const templates = (await getAllPages(this, '/templates', 500)) as Template[];

				return templates.map((template) => ({
					name: template.name,
					value: template.template_id,
				}));
			},
			async getRegionList(this: ILoadOptionsFunctions) {
				const response = await browserActRequest(this, {
					method: 'GET',
					endpoint: '/regions',
				});

				const regions: Region[] = response || [];

				return regions.map((region) => ({
					name: region.name,
					value: region.code,
				}));
			},
		},
	};

	async execute(this: IExecuteFunctions) {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				const timeout = Number(this.getNodeParameter('timeout', i) as number) || 3600;
				const limit = Math.min(Math.ceil((timeout * 1000) / QUERY_DELAY), QUERY_LIMIT);

				const type = this.getNodeParameter('type', i) as string;

				if (timeout < 0) {
					throw new NodeOperationError(this.getNode(), 'Timeout needs to be greater than 0', {
						itemIndex: i,
					});
				}

				if (resource !== 'workflow' || operation !== 'runWorkflow') {
					throw new NodeOperationError(this.getNode(), 'Unsupported BrowserAct operation', {
						itemIndex: i,
					});
				}

				const isTemplate = isTemplateTask(type);
				const selectedId = isTemplate
					? (this.getNodeParameter('templateId', i) as string)
					: (this.getNodeParameter('workflowId', i) as string);
				if (!selectedId) {
					throw new NodeOperationError(
						this.getNode(),
						isTemplate ? 'Please select a template bot!' : 'Please select a bot!',
						{ itemIndex: i },
					);
				}

				const botDetail = await browserActRequest(this, {
					method: 'GET',
					endpoint: isTemplate
						? `/templates/${encodePathSegment(selectedId)}`
						: `/${encodePathSegment(selectedId)}`,
				});
				const workflowConfig = this.getNodeParameter('workflowConfig', i) as {
					value?: Record<string, unknown> | null;
				};
				let input: Record<string, unknown>;
				try {
					input = buildRunInput(workflowConfig, (botDetail?.input_schema || {}) as JsonSchema);
				} catch (error) {
					throw new NodeOperationError(
						this.getNode(),
						error instanceof Error ? error.message : String(error),
						{ itemIndex: i },
					);
				}

				const runTaskBody: Record<string, unknown> = { input };
				if (isTemplate) {
					const proxyRegion = this.getNodeParameter('proxyRegion', i) as string;
					if (proxyRegion) runTaskBody.proxy_region = proxyRegion;
				}

				const response = await browserActRequest(this, {
					method: 'POST',
					endpoint: isTemplate
						? `/templates/${encodePathSegment(selectedId)}/runs`
						: `/${encodePathSegment(selectedId)}/runs`,
					body: runTaskBody,
				});

				const taskId = response.task_id;

				if (!taskId) {
					// push failure for this item
					returnData.push({
						json: { error: 'No task id returned', taskId },
						pairedItem: { item: i },
					});
					continue;
				}

				let taskDetail: any = null;
				let needStop = true;

				for (let j = 0; j < limit; j++) {
					await sleep(QUERY_DELAY);

					const status = await browserActRequest(this, {
						method: 'GET',
						endpoint: `/runs/${encodePathSegment(taskId)}/status`,
					});

					if (isTerminalStatus(status.status)) {
						taskDetail = await browserActRequest(this, {
							method: 'GET',
							endpoint: `/runs/${encodePathSegment(taskId)}`,
						});
						needStop = false;
						break;
					}
				}

				if (needStop) {
					try {
						await browserActRequest(this, {
							method: 'POST',
							endpoint: `/runs/${encodePathSegment(taskId)}/cancel`,
						});
					} catch (cancelError) {
						const latestDetail = await browserActRequest(this, {
							method: 'GET',
							endpoint: `/runs/${encodePathSegment(taskId)}`,
						});
						if (!isTerminalStatus(latestDetail.status)) throw cancelError;
						taskDetail = latestDetail;
					}

					if (!taskDetail) {
						taskDetail = await browserActRequest(this, {
							method: 'GET',
							endpoint: `/runs/${encodePathSegment(taskId)}`,
						});
					}
				}

				if (taskDetail) {
					returnData.push({
						json: taskDetail as INodeExecutionData['json'],
						pairedItem: { item: i },
					});
				} else {
					returnData.push({
						json: { error: 'Error', taskId },
						pairedItem: { item: i },
					});
				}
			} catch (error) {
				const errorMessage = error instanceof Error ? error.message : String(error);

				if (this.continueOnFail && this.continueOnFail()) {
					returnData.push({
						json: {
							error: errorMessage,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				throw error;
			}
		}

		return [returnData];
	}
}
