import {
  getFoundationModelDeploymentId,
  getResourceGroup
} from '@sap-ai-sdk/ai-api/internal.js';
import { compress as compressMiddleware } from '@sap-cloud-sdk/http-client';

import { RptApi } from './internal.ts';

import type { ModelDeployment } from '@sap-ai-sdk/ai-api';
import type { SapRptModel } from '@sap-ai-sdk/core/internal.js';
import type { HttpDestinationOrFetchOptions } from '@sap-cloud-sdk/connectivity';

import type {
  PredictRequestPayload,
  PredictResponsePayload
} from './client/rpt/index.ts';
import type {
  DataSchema,
  PredictionData,
  RptRequestOptions,
  ParquetPayload
} from './types.ts';

/**
 * Representation of an RPT client to make predictions.
 */
export class RptClient {
  private modelDeployment: ModelDeployment<SapRptModel>;
  private destination?: HttpDestinationOrFetchOptions;

  /**
   * Creates an instance of the RPT client.
   * @param modelDeployment - This configuration is used to retrieve a deployment. Depending on the configuration use either the given deployment ID or the model name to retrieve matching deployments. If model and deployment ID are given, the model is verified against the deployment.
   * @param destination - The destination to use for the request.
   */
  constructor(
    modelDeployment: ModelDeployment<SapRptModel>,
    destination?: HttpDestinationOrFetchOptions
  ) {
    this.modelDeployment = modelDeployment;
    this.destination = destination;
  }

  /**
   * Predict based on data schema and prediction data.
   * Prefer using this method when the data schema is known.
   * @param dataSchema - Prediction data follows this schema. When using TypeScript, the data schema type is used to infer the types of the prediction data. In that case, the data schema must be provided as a constant (`as const`).
   * @param predictionData - Data to base prediction on.
   * @param requestConfig - Custom request configuration.
   * @returns Prediction response.
   */
  async predictWithSchema<const T extends DataSchema>(
    dataSchema: T,
    predictionData: PredictionData<T>,
    requestConfig: RptRequestOptions = {}
  ): Promise<PredictResponsePayload> {
    return this.executePrediction(predictionData, dataSchema, requestConfig);
  }

  /**
   * Predict based on prediction data with data schema inferred.
   * Prefer using `predictWithSchema` when the data schema is known.
   * @param predictionData - Data to base prediction on.
   * @param requestConfig - Custom request configuration.
   * @returns Prediction response.
   */
  async predictWithoutSchema(
    predictionData: PredictionData<DataSchema>,
    requestConfig: RptRequestOptions = {}
  ): Promise<PredictResponsePayload> {
    return this.executePrediction(predictionData, undefined, requestConfig);
  }

  /**
   * Predict based on Parquet file data.
   * Parquet is a binary tabular data format with typed columns.
   * @param payload - Parquet data and prediction configuration to base prediction on.
   * @param requestConfig - Custom request configuration.
   * @returns Prediction response.
   */
  async predictParquet(
    payload: ParquetPayload,
    requestConfig: Omit<RptRequestOptions, 'compress'> = {}
  ): Promise<PredictResponsePayload> {
    // Validate that parquetData is of type Blob
    // JavaScript has a few Blob-like types for binary data (e.g., Buffer, ArrayBuffer, etc.) which
    // users might try to use here.
    // Note: This check also covers File
    if (!(payload.file instanceof Blob)) {
      throw new Error(
        `file must be of type Blob or File. Received: ${typeof payload.file}`
      );
    }

    // Workaround: Endpoint requires a filename that ends with .parquet
    // Preserve any filename if parquetData is already a File
    const file =
      payload.file instanceof File
        ? payload.file
        : new File([payload.file], 'blob.parquet', { type: payload.file.type });

    const { resourceGroup, deploymentId } =
      await this.getResourceGroupAndDeploymentId();

    return RptApi.predictParquet({ ...payload, file })
      .setBasePath(`/inference/deployments/${deploymentId}`)
      .addCustomHeaders({
        'ai-resource-group': resourceGroup || 'default'
      })
      .addCustomRequestConfiguration(requestConfig)
      .execute(this.destination);
  }

  /**
   * Predict based on data schema and prediction data.
   * @param predictionData - Data to base prediction on.
   * @param dataSchema - Prediction data follows this schema.
   * @param requestConfig - Custom request configuration.
   * @returns Prediction response.
   */
  private async executePrediction<const T extends DataSchema>(
    predictionData: PredictionData<T>,
    dataSchema?: T,
    requestConfig: RptRequestOptions = {}
  ): Promise<PredictResponsePayload> {
    const { resourceGroup, deploymentId } =
      await this.getResourceGroupAndDeploymentId();

    const body = this.buildBody(predictionData, dataSchema);

    const { compress, ...customRequestConfig } = requestConfig;

    if (compress?.mode !== 'never') {
      customRequestConfig.middleware = [
        compressMiddleware({
          ...compress,
          compressOptions: { level: 1, ...compress?.compressOptions }
        }),
        ...(customRequestConfig.middleware || [])
      ];
    }

    return RptApi.predict(body)
      .setBasePath(`/inference/deployments/${deploymentId}`)
      .addCustomHeaders({ 'ai-resource-group': resourceGroup || 'default' })
      .addCustomRequestConfiguration(customRequestConfig)
      .execute(this.destination);
  }

  private buildBody<T extends DataSchema>(
    predictionData: PredictionData<T>,
    dataSchema?: T
  ): PredictRequestPayload {
    const { rows, columns, ...restData } = predictionData;

    const base = {
      data_schema: dataSchema
        ? Object.fromEntries(
            dataSchema.map(({ name, ...schemaFieldConfig }) => [
              name,
              schemaFieldConfig
            ])
          )
        : null,
      ...restData
    };

    const skipBooleanCoercion =
      dataSchema != null &&
      !dataSchema.some(field => field.dtype.toLowerCase() === 'boolean');

    if (rows) {
      return {
        ...base,
        rows: skipBooleanCoercion ? rows : coerceBooleanRows(rows)
      };
    }

    if (columns) {
      return {
        ...base,
        columns: skipBooleanCoercion
          ? (columns as Record<string, (string | number | null)[]>)
          : coerceBooleanColumns(columns)
      };
    }

    throw new Error(
      'Could not build body: either rows or columns must be provided.'
    );
  }

  /**
   * Gets the resource group and deployment ID for the RPT model.
   * @returns Object containing resource group and deployment ID.
   */
  private async getResourceGroupAndDeploymentId() {
    const deploymentId = await getFoundationModelDeploymentId(
      this.modelDeployment,
      'aicore-sap',
      this.destination
    );

    const resourceGroup = getResourceGroup(this.modelDeployment);

    return { resourceGroup, deploymentId };
  }
}

function coerceBooleanRows(
  rows: Record<string, string | number | boolean | null>[]
): Record<string, string | number | null>[] {
  let result: Record<string, string | number | null>[] | undefined;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let copiedRow: Record<string, string | number | null> | undefined;

    for (const key in row) {
      if (Object.hasOwn(row, key) && typeof row[key] === 'boolean') {
        copiedRow ??= { ...row } as Record<string, string | number | null>;
        copiedRow[key] = String(row[key]);
      }
    }

    if (copiedRow) {
      result ??= rows.slice(0, i) as Record<string, string | number | null>[];
      result.push(copiedRow);
    } else if (result) {
      result.push(row as Record<string, string | number | null>);
    }
  }

  return result ?? (rows as Record<string, string | number | null>[]);
}

function coerceBooleanColumns(
  columns: Record<string, (string | number | boolean | null)[]>
): Record<string, (string | number | null)[]> {
  let result: Record<string, (string | number | null)[]> | undefined;

  for (const key in columns) {
    if (!Object.hasOwn(columns, key)) {
      continue;
    }
    const values = columns[key];
    let copiedValues: (string | number | null)[] | undefined;

    for (let i = 0; i < values.length; i++) {
      const value = values[i];
      if (typeof value === 'boolean') {
        copiedValues ??= values.slice(0, i) as (string | number | null)[];
        copiedValues.push(String(value));
      } else if (copiedValues) {
        copiedValues.push(value);
      }
    }

    if (copiedValues) {
      result ??= { ...columns } as Record<string, (string | number | null)[]>;
      result[key] = copiedValues;
    }
  }

  return result ?? (columns as Record<string, (string | number | null)[]>);
}
