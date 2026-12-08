import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  compareAIModels,
  getAIProvider,
  listAIProviders,
  listAIUsageLogs,
  listTaskAssignments,
  runAssignedAITask,
  saveAIProvider,
  saveTaskAssignment,
  testAIProviderConnection,
} from './server/ai/aiRouter.ts';
import {
  canAuthorizePublish,
  getMarketplace,
  listMarketplaces,
  researchMarketplacePrices,
  saveMarketplace,
  testMarketplaceConnection,
} from './server/connectors/marketplaces.ts';
import {
  getSupplier,
  listSuppliers,
  saveSupplier,
  searchSupplierCatalog,
  testSupplierConnection,
} from './server/connectors/suppliers.ts';
import { encryptSecret, maskSecret, validateOutboundUrl } from './server/cryptoVault.ts';
import {
  getDb,
  getWorkspaceSettings,
  logActivity,
  saveWorkspaceSettings,
} from './server/db.ts';
import { runUniversalDiscovery } from './server/discoveryEngine.ts';
import type {
  ActivityEvent,
  AIProviderConfig,
  AITaskAssignment,
  AITaskKey,
  AppSettings,
  AutomationRule,
  ChannelOrder,
  DiscoveryConfig,
  FeedbackCampaign,
  FeedbackLog,
  HelpdeskTicket,
  InventoryItem,
  ListingDraft,
  ListingTemplate,
  MarketplaceConnector,
  ProductRecord,
  ProductStatus,
  SupplierConnector,
} from './src/types/commerce.ts';
import { getMarketplaceFeeDefaults } from './src/utils/commerceMath.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const db = getDb();
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '2mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'universal-commerce-ai-agent', timestamp: new Date().toISOString() });
  });

  // Bootstrap full state (zero secrets returned)
  app.get('/api/bootstrap', (_req, res) => {
    try {
      const productRows = db
        .prepare('SELECT payload FROM products ORDER BY updated_at DESC')
        .all() as Array<{ payload: string }>;
      const products = productRows.map((r) => JSON.parse(r.payload) as ProductRecord);

      const cfgRows = db
        .prepare('SELECT payload FROM discovery_configs ORDER BY created_at DESC')
        .all() as Array<{ payload: string }>;
      const discoveryConfigs = cfgRows.map((r) => JSON.parse(r.payload) as DiscoveryConfig);

      const draftRows = db
        .prepare('SELECT payload FROM listing_drafts ORDER BY updated_at DESC')
        .all() as Array<{ payload: string }>;
      const listingDrafts = draftRows.map((r) => JSON.parse(r.payload) as ListingDraft);

      const actRows = db
        .prepare('SELECT payload FROM activity_logs ORDER BY created_at DESC LIMIT 40')
        .all() as Array<{ payload: string }>;
      const activityLogs = actRows.map((r) => JSON.parse(r.payload) as ActivityEvent);

      const invRows = db
        .prepare('SELECT payload FROM inventory_items ORDER BY updated_at DESC')
        .all() as Array<{ payload: string }>;
      const inventoryItems = invRows.map((r) => JSON.parse(r.payload) as InventoryItem);

      const orderRows = db
        .prepare('SELECT payload FROM channel_orders ORDER BY ordered_at DESC')
        .all() as Array<{ payload: string }>;
      const orders = orderRows.map((r) => JSON.parse(r.payload) as ChannelOrder);

      const ticketRows = db
        .prepare('SELECT payload FROM helpdesk_tickets ORDER BY updated_at DESC')
        .all() as Array<{ payload: string }>;
      const helpdeskTickets = ticketRows.map((r) => JSON.parse(r.payload) as HelpdeskTicket);

      const campRows = db
        .prepare('SELECT payload FROM feedback_campaigns')
        .all() as Array<{ payload: string }>;
      const feedbackCampaigns = campRows.map((r) => JSON.parse(r.payload) as FeedbackCampaign);

      const flogRows = db
        .prepare('SELECT payload FROM feedback_logs ORDER BY sent_at DESC LIMIT 30')
        .all() as Array<{ payload: string }>;
      const feedbackLogs = flogRows.map((r) => JSON.parse(r.payload) as FeedbackLog);

      const ruleRows = db
        .prepare('SELECT payload FROM automation_rules')
        .all() as Array<{ payload: string }>;
      const automationRules = ruleRows.map((r) => JSON.parse(r.payload) as AutomationRule);

      const tplRows = db
        .prepare('SELECT payload FROM listing_templates ORDER BY updated_at DESC')
        .all() as Array<{ payload: string }>;
      const listingTemplates = tplRows.map((r) => JSON.parse(r.payload) as ListingTemplate);

      const todayPrefix = new Date().toISOString().slice(0, 10);
      const discoveredToday = products.filter((p) => p.discoveredAt.startsWith(todayPrefix)).length;
      const settings = getWorkspaceSettings();

      res.json({
        products,
        discoveryConfigs,
        suppliers: listSuppliers(),
        marketplaces: listMarketplaces(),
        aiProviders: listAIProviders(),
        taskAssignments: listTaskAssignments(),
        aiUsageLogs: listAIUsageLogs(60),
        listingDrafts,
        inventoryItems,
        orders,
        helpdeskTickets,
        feedbackCampaigns,
        feedbackLogs,
        automationRules,
        listingTemplates,
        activityLogs,
        settings,
        dailyProgress: {
          discoveredToday,
          dailyTarget: settings.defaultDailyTarget,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load workspace' });
    }
  });

  // Products CRUD & Queue Decisions
  app.patch('/api/products/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM products WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as ProductRecord;
    const body = req.body as Partial<ProductRecord>;
    const updated: ProductRecord = {
      ...existing,
      ...body,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    db.prepare(
      'UPDATE products SET title = ?, category = ?, status = ?, opportunity_score = ?, updated_at = ?, payload = ? WHERE id = ?'
    ).run(
      updated.title,
      updated.category,
      updated.status,
      updated.opportunityScore,
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );

    if (body.status && body.status !== existing.status) {
      logActivity('queue', `Updated "${updated.title.slice(0, 42)}"`, `Status changed from ${existing.status} to ${body.status}.`);
    }
    res.json({ product: updated });
  });

  app.post('/api/products/bulk-status', (req, res) => {
    const { ids, status } = req.body as { ids?: string[]; status?: ProductStatus };
    if (!Array.isArray(ids) || !status) {
      res.status(400).json({ error: 'ids array and status are required' });
      return;
    }
    const now = new Date().toISOString();
    const selectStmt = db.prepare('SELECT payload FROM products WHERE id = ?');
    const updateStmt = db.prepare(
      'UPDATE products SET status = ?, updated_at = ?, payload = ? WHERE id = ?'
    );
    const updatedList: ProductRecord[] = [];
    for (const id of ids) {
      const row = selectStmt.get(id) as { payload: string } | undefined;
      if (!row) continue;
      const p = JSON.parse(row.payload) as ProductRecord;
      p.status = status;
      p.updatedAt = now;
      updateStmt.run(status, now, JSON.stringify(p), id);
      updatedList.push(p);
    }
    logActivity('queue', `Bulk updated ${updatedList.length} products`, `Applied status "${status}".`);
    res.json({ updated: updatedList });
  });

  app.delete('/api/products/:id', (req, res) => {
    const id = req.params.id;
    const result = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    logActivity('queue', 'Removed product from pipeline', `Product ID ${id} deleted.`);
    res.json({ ok: true });
  });

  // AI Research enrichment for a specific product
  app.post('/api/products/:id/ai-research', async (req, res) => {
    const id = req.params.id;
    const { taskKey = 'product_research', overrideProviderId, overrideModelId } = req.body as {
      taskKey?: AITaskKey;
      overrideProviderId?: string;
      overrideModelId?: string;
    };
    const row = db.prepare('SELECT payload FROM products WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const product = JSON.parse(row.payload) as ProductRecord;
    const prompt = `Analyze this e-commerce product for task "${taskKey}":
Title: ${product.title}
Category: ${product.category}
Target Country: ${product.targetCountry}
Marketplace: ${product.primaryMarketplace}
Selling Price: $${product.sellingPrice}
Supplier Cost: $${product.supplierCost} + Shipping: $${product.shippingCost}
Estimated Monthly Sales: ${product.estimatedMonthlySales}
Competition Level: ${product.competitionLevel}
Specifications: ${JSON.stringify(product.specifications)}

Provide concise, actionable commercial intelligence (demand drivers, competitive differentiation, margin risks, and concrete recommendation in under 180 words).`;

    try {
      const aiRes = await runAssignedAITask({
        taskKey,
        prompt,
        systemInstruction:
          'You are a senior e-commerce market analyst. Be concrete, quantitative, and concise.',
        overrideProviderId,
        overrideModelId,
      });

      const updated: ProductRecord = {
        ...product,
        researchNotes: {
          demandSummary: product.researchNotes?.demandSummary || '',
          competitionSummary: product.researchNotes?.competitionSummary || '',
          riskFactors: product.researchNotes?.riskFactors || [],
          targetAudience: product.researchNotes?.targetAudience || '',
          aiSummary: aiRes.text,
          aiModelUsed: `${aiRes.providerName} (${aiRes.modelId})`,
          researchedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      };

      db.prepare('UPDATE products SET updated_at = ?, payload = ? WHERE id = ?').run(
        updated.updatedAt,
        JSON.stringify(updated),
        id
      );

      logActivity(
        'research',
        `AI ${taskKey} on ${product.sku}`,
        `Generated via ${aiRes.providerName} (${aiRes.modelId}) in ${aiRes.latencyMs}ms.`
      );
      res.json({ product: updated, aiResult: aiRes });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'AI analysis failed' });
    }
  });

  // Discovery Configs & Execution
  app.post('/api/discovery/configs', (req, res) => {
    const cfg = req.body as Partial<DiscoveryConfig>;
    if (!cfg.name || !cfg.name.trim()) {
      res.status(400).json({ error: 'Configuration name is required' });
      return;
    }
    const now = new Date().toISOString();
    const full: DiscoveryConfig = {
      id: cfg.id || `cfg-${Date.now()}`,
      name: cfg.name.trim(),
      categories: Array.isArray(cfg.categories) ? cfg.categories : [],
      allCategories: Boolean(cfg.allCategories),
      keywords: Array.isArray(cfg.keywords) ? cfg.keywords : [],
      dailyTarget: Math.max(1, Math.min(500, Number(cfg.dailyTarget) || 25)),
      minCost: Math.max(0, Number(cfg.minCost) || 0),
      maxCost: Math.max(1, Number(cfg.maxCost) || 200),
      targetCountries: Array.isArray(cfg.targetCountries) && cfg.targetCountries.length > 0 ? cfg.targetCountries : ['US'],
      targetMarketplaces: Array.isArray(cfg.targetMarketplaces) && cfg.targetMarketplaces.length > 0 ? cfg.targetMarketplaces : ['ebay'],
      minExpectedProfit: Number(cfg.minExpectedProfit) || 0,
      minNetMarginPct: Number(cfg.minNetMarginPct) || 0,
      enabledSuppliers: Array.isArray(cfg.enabledSuppliers) ? cfg.enabledSuppliers : [],
      createdAt: cfg.createdAt || now,
    };

    db.prepare(
      'INSERT OR REPLACE INTO discovery_configs (id, name, created_at, payload) VALUES (?, ?, ?, ?)'
    ).run(full.id, full.name, full.createdAt, JSON.stringify(full));

    logActivity('discovery', `Saved discovery config "${full.name}"`, `Daily target: ${full.dailyTarget} products.`);
    res.json({ config: full });
  });

  app.delete('/api/discovery/configs/:id', (req, res) => {
    db.prepare('DELETE FROM discovery_configs WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  });

  app.post('/api/discovery/run', (req, res) => {
    const config = req.body as DiscoveryConfig;
    if (!config || typeof config.dailyTarget !== 'number' || config.dailyTarget < 1) {
      res.status(400).json({ error: 'Valid discovery configuration with dailyTarget >= 1 is required' });
      return;
    }
    try {
      const result = runUniversalDiscovery(config);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Discovery run failed' });
    }
  });

  // Supplier Hub routes
  app.post('/api/suppliers', (req, res) => {
    const body = req.body as Partial<SupplierConnector>;
    if (!body.name?.trim() || !body.baseUrl?.trim()) {
      res.status(400).json({ error: 'Supplier name and baseUrl are required' });
      return;
    }
    const urlCheck = validateOutboundUrl(body.baseUrl.trim());
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }
    const id = body.id || `sup-${Date.now()}`;
    const connector: SupplierConnector = {
      id,
      name: body.name.trim(),
      type: body.type || 'custom',
      enabled: body.enabled ?? true,
      baseUrl: body.baseUrl.trim(),
      authHeaderName: body.authHeaderName?.trim() || 'Authorization',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: body.capabilities || {
        supportsSearch: true,
        supportsCostLookup: true,
        supportsLiveShipping: false,
        supportsInventory: false,
        supportsSpecs: false,
        supportsOrderSync: false,
      },
      notes: body.notes?.trim() || 'Custom REST supplier connector.',
    };
    saveSupplier(connector);
    logActivity('supplier', `Added supplier "${connector.name}"`, 'Custom connector registered.');
    res.json({ supplier: connector });
  });

  app.patch('/api/suppliers/:id', (req, res) => {
    const existing = getSupplier(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    const body = req.body as Partial<SupplierConnector>;
    if (body.baseUrl) {
      const check = validateOutboundUrl(body.baseUrl);
      if (!check.valid) {
        res.status(400).json({ error: check.reason });
        return;
      }
    }
    const updated: SupplierConnector = {
      ...existing,
      ...body,
      id: existing.id,
      connectionStatus:
        body.enabled === false ? 'disabled' : existing.hasCredentials ? existing.connectionStatus : 'unconfigured',
    };
    saveSupplier(updated);
    res.json({ supplier: updated });
  });

  app.post('/api/suppliers/:id/credentials', (req, res) => {
    const existing = getSupplier(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    const { apiKey } = req.body as { apiKey?: string };
    if (!apiKey || apiKey.trim().length < 6) {
      res.status(400).json({ error: 'API credential must be at least 6 characters' });
      return;
    }
    const encrypted = encryptSecret(apiKey.trim());
    const masked = maskSecret(apiKey.trim());
    db.prepare(
      'INSERT OR REPLACE INTO encrypted_secrets (scope, entity_id, encrypted_value, masked_value, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('supplier', existing.id, encrypted, masked, new Date().toISOString());

    existing.hasCredentials = true;
    existing.maskedCredential = masked;
    existing.connectionStatus = 'unconfigured';
    saveSupplier(existing);
    logActivity('supplier', `Saved encrypted credentials for ${existing.name}`, `Masked token ${masked} stored in backend vault.`);
    res.json({ supplier: existing });
  });

  app.post('/api/suppliers/:id/test', async (req, res) => {
    try {
      const result = await testSupplierConnection(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Test failed' });
    }
  });

  app.get('/api/suppliers/catalog', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    const category = typeof req.query.category === 'string' ? req.query.category : '';
    const supplierId = typeof req.query.supplierId === 'string' ? req.query.supplierId : '';
    const items = searchSupplierCatalog({ query, category, supplierId });
    res.json({ items });
  });

  // Marketplace Hub routes
  app.post('/api/marketplaces', (req, res) => {
    const body = req.body as Partial<MarketplaceConnector>;
    if (!body.name?.trim() || !body.baseUrl?.trim()) {
      res.status(400).json({ error: 'Marketplace name and baseUrl are required' });
      return;
    }
    const urlCheck = validateOutboundUrl(body.baseUrl.trim());
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }
    const connector: MarketplaceConnector = {
      id: body.id || `mkt-${Date.now()}`,
      name: body.name.trim(),
      type: body.type || 'custom',
      enabled: body.enabled ?? true,
      publishingEnabled: false, // Always disabled by default
      countries: Array.isArray(body.countries) && body.countries.length > 0 ? body.countries : ['US'],
      defaultFeePct: Number(body.defaultFeePct) || 12,
      baseUrl: body.baseUrl.trim(),
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: body.capabilities || {
        supportsProductSearch: true,
        supportsPricingTrends: false,
        supportsCategoryFees: true,
        supportsDraftPreparation: true,
        supportsDirectPublish: false,
      },
      policyNote: body.policyNote?.trim() || 'Custom marketplace connector. Direct publishing disabled by default.',
    };
    saveMarketplace(connector);
    logActivity('marketplace', `Added marketplace "${connector.name}"`, 'Publishing disabled by default.');
    res.json({ marketplace: connector });
  });

  app.patch('/api/marketplaces/:id', (req, res) => {
    const existing = getMarketplace(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Marketplace not found' });
      return;
    }
    const body = req.body as Partial<MarketplaceConnector>;
    const updated: MarketplaceConnector = {
      ...existing,
      ...body,
      id: existing.id,
    };
    saveMarketplace(updated);
    res.json({ marketplace: updated });
  });

  app.post('/api/marketplaces/:id/credentials', (req, res) => {
    const existing = getMarketplace(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Marketplace not found' });
      return;
    }
    const { apiKey } = req.body as { apiKey?: string };
    if (!apiKey || apiKey.trim().length < 6) {
      res.status(400).json({ error: 'Credential must be at least 6 characters' });
      return;
    }
    const encrypted = encryptSecret(apiKey.trim());
    const masked = maskSecret(apiKey.trim());
    db.prepare(
      'INSERT OR REPLACE INTO encrypted_secrets (scope, entity_id, encrypted_value, masked_value, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('marketplace', existing.id, encrypted, masked, new Date().toISOString());

    existing.hasCredentials = true;
    existing.maskedCredential = masked;
    saveMarketplace(existing);
    logActivity('marketplace', `Saved encrypted credentials for ${existing.name}`, `Masked token ${masked} stored in backend vault.`);
    res.json({ marketplace: existing });
  });

  app.post('/api/marketplaces/:id/test', async (req, res) => {
    try {
      const result = await testMarketplaceConnection(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Test failed' });
    }
  });

  app.get('/api/marketplaces/research', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : 'universal product';
    const country = typeof req.query.country === 'string' ? req.query.country : 'US';
    const marketplaceId = typeof req.query.marketplaceId === 'string' ? req.query.marketplaceId : '';
    const benchmarks = researchMarketplacePrices({
      query,
      country,
      marketplaceIds: marketplaceId ? [marketplaceId] : undefined,
    });
    res.json({ benchmarks });
  });

  // AI Model Hub routes
  app.post('/api/ai/providers', (req, res) => {
    const body = req.body as Partial<AIProviderConfig>;
    if (!body.name?.trim() || !body.baseUrl?.trim() || !body.defaultModel?.trim()) {
      res.status(400).json({ error: 'Provider name, baseUrl, and defaultModel are required' });
      return;
    }
    const urlCheck = validateOutboundUrl(body.baseUrl.trim());
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.reason });
      return;
    }
    const provider: AIProviderConfig = {
      id: body.id || `ai-${Date.now()}`,
      name: body.name.trim(),
      type: 'custom_openai',
      enabled: body.enabled ?? true,
      isDefault: false,
      isFallback: false,
      baseUrl: body.baseUrl.trim(),
      defaultModel: body.defaultModel.trim(),
      availableModels:
        Array.isArray(body.availableModels) && body.availableModels.length > 0
          ? body.availableModels
          : [body.defaultModel.trim()],
      hasCredentials: false,
      credentialSource: 'none',
      connectionStatus: 'unconfigured',
      monthlySpendLimitUsd: Math.max(1, Number(body.monthlySpendLimitUsd) || 25),
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    };
    saveAIProvider(provider);
    logActivity('ai', `Added custom AI provider "${provider.name}"`, `Endpoint ${provider.baseUrl}`);
    res.json({ provider });
  });

  app.patch('/api/ai/providers/:id', (req, res) => {
    const existing = getAIProvider(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'AI provider not found' });
      return;
    }
    const body = req.body as Partial<AIProviderConfig>;
    if (body.isDefault) {
      for (const other of listAIProviders()) {
        if (other.id !== existing.id && other.isDefault) {
          other.isDefault = false;
          saveAIProvider(other);
        }
      }
    }
    if (body.isFallback) {
      for (const other of listAIProviders()) {
        if (other.id !== existing.id && other.isFallback) {
          other.isFallback = false;
          saveAIProvider(other);
        }
      }
    }
    const updated: AIProviderConfig = {
      ...existing,
      ...body,
      id: existing.id,
      type: existing.type,
    };
    saveAIProvider(updated);
    res.json({ provider: updated, allProviders: listAIProviders() });
  });

  app.post('/api/ai/providers/:id/credentials', (req, res) => {
    const existing = getAIProvider(req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'AI provider not found' });
      return;
    }
    if (existing.type === 'gemini') {
      res.status(400).json({
        error: 'Google Gemini uses the server-side GEMINI_API_KEY environment secret and cannot be overwritten from the client.',
      });
      return;
    }
    const { apiKey } = req.body as { apiKey?: string };
    if (!apiKey || apiKey.trim().length < 8) {
      res.status(400).json({ error: 'API key must be at least 8 characters' });
      return;
    }
    const encrypted = encryptSecret(apiKey.trim());
    const masked = maskSecret(apiKey.trim());
    db.prepare(
      'INSERT OR REPLACE INTO encrypted_secrets (scope, entity_id, encrypted_value, masked_value, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run('ai_provider', existing.id, encrypted, masked, new Date().toISOString());

    existing.hasCredentials = true;
    existing.credentialSource = 'encrypted_vault';
    existing.maskedCredential = masked;
    existing.enabled = true;
    saveAIProvider(existing);
    logActivity('ai', `Updated API key for ${existing.name}`, `Encrypted secret ${masked} saved.`);
    res.json({ provider: existing });
  });

  app.post('/api/ai/providers/:id/test', async (req, res) => {
    try {
      const result = await testAIProviderConnection(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Test failed' });
    }
  });

  app.put('/api/ai/tasks', (req, res) => {
    const assignment = req.body as AITaskAssignment;
    if (!assignment?.taskKey || !assignment.providerId || !assignment.modelId) {
      res.status(400).json({ error: 'taskKey, providerId, and modelId are required' });
      return;
    }
    saveTaskAssignment(assignment);
    res.json({ assignment, allAssignments: listTaskAssignments() });
  });

  app.post('/api/ai/run', async (req, res) => {
    const { taskKey, prompt, systemInstruction, overrideProviderId, overrideModelId } = req.body as {
      taskKey?: AITaskKey;
      prompt?: string;
      systemInstruction?: string;
      overrideProviderId?: string;
      overrideModelId?: string;
    };
    if (!taskKey || !prompt?.trim()) {
      res.status(400).json({ error: 'taskKey and prompt are required' });
      return;
    }
    try {
      const result = await runAssignedAITask({
        taskKey,
        prompt: prompt.trim(),
        systemInstruction: systemInstruction || 'You are a concise e-commerce commerce analyst.',
        overrideProviderId,
        overrideModelId,
      });
      res.json({ result });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'AI execution failed' });
    }
  });

  // Workspace-wide Ask With AI Assistant (context-aware across every page)
  app.post('/api/ai/ask', async (req, res) => {
    const {
      section = 'dashboard',
      question,
      selectedProductId,
      history = [],
    } = req.body as {
      section?: string;
      question?: string;
      selectedProductId?: string | null;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };

    if (!question?.trim()) {
      res.status(400).json({ error: 'Please enter a question for Ask With AI.' });
      return;
    }

    const products = (
      db.prepare('SELECT payload FROM products ORDER BY opportunity_score DESC LIMIT 12').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as ProductRecord);

    const activeProduct =
      (selectedProductId && products.find((p) => p.id === selectedProductId)) || products[0] || null;

    const invItems = (
      db.prepare('SELECT payload FROM inventory_items').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as InventoryItem);

    const orders = (
      db.prepare('SELECT payload FROM channel_orders ORDER BY ordered_at DESC LIMIT 10').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as ChannelOrder);

    const tickets = (
      db.prepare('SELECT payload FROM helpdesk_tickets ORDER BY updated_at DESC LIMIT 10').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as HelpdeskTicket);

    const campaigns = (
      db.prepare('SELECT payload FROM feedback_campaigns').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as FeedbackCampaign);

    const rules = (
      db.prepare('SELECT payload FROM automation_rules').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as AutomationRule);

    const drafts = (
      db.prepare('SELECT payload FROM listing_drafts ORDER BY updated_at DESC LIMIT 8').all() as Array<{ payload: string }>
    ).map((r) => JSON.parse(r.payload) as ListingDraft);

    const settings = getWorkspaceSettings();

    const contextSummary = {
      activePage: section,
      workspace: {
        name: settings.workspaceName,
        currency: settings.defaultCurrency,
        country: settings.defaultCountry,
        publishingUnlocked: settings.allowMarketplacePublishing,
      },
      selectedProduct: activeProduct
        ? {
            sku: activeProduct.sku,
            title: activeProduct.title,
            category: activeProduct.category,
            sellingPrice: activeProduct.sellingPrice,
            supplierCost: activeProduct.supplierCost,
            shippingCost: activeProduct.shippingCost,
            marketplaceFeePct: activeProduct.marketplaceFeePct,
            opportunityScore: activeProduct.opportunityScore,
            estimatedMonthlySales: activeProduct.estimatedMonthlySales,
            competitionLevel: activeProduct.competitionLevel,
            primaryMarketplace: activeProduct.primaryMarketplace,
          }
        : null,
      catalogCount: products.length,
      topProducts: products.slice(0, 5).map((p) => ({
        sku: p.sku,
        title: p.title,
        score: p.opportunityScore,
        price: p.sellingPrice,
        status: p.status,
      })),
      inventorySummary: {
        totalSkus: invItems.length,
        lowOrOutStock: invItems
          .filter((i) => i.syncStatus === 'low_stock' || i.syncStatus === 'out_of_stock')
          .map((i) => ({ sku: i.sku, masterStock: i.masterStock, bufferQty: i.bufferQty, status: i.syncStatus })),
      },
      ordersSummary: {
        totalOrders: orders.length,
        awaitingShipment: orders.filter((o) => o.status === 'awaiting_shipment').map((o) => ({
          orderNumber: o.orderNumber,
          channel: o.marketplaceName,
          total: o.totalAmount,
          multiItem: o.isMultiItem,
        })),
        returns: orders.filter((o) => o.status === 'return_requested').map((o) => o.orderNumber),
      },
      helpdeskSummary: {
        openOrEscalated: tickets
          .filter((t) => t.status !== 'resolved')
          .map((t) => ({ ticketNumber: t.ticketNumber, channel: t.marketplaceName, status: t.status, subject: t.subject })),
      },
      automationSummary: {
        activeCampaigns: campaigns.filter((c) => c.enabled).map((c) => `${c.name} (${c.sentCount} sent)`),
        activeRules: rules.filter((r) => r.enabled).map((r) => `${r.name} (${r.executionsCount} runs)`),
      },
      recentDraftsCount: drafts.length,
    };

    const conversationText = history
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Seller' : 'Assistant'}: ${m.content}`)
      .join('\n');

    const prompt = `Current Page: ${section}
${conversationText ? `Recent Conversation:\n${conversationText}\n\n` : ''}Seller Message: ${question.trim()}

Reference Workspace Context (use ONLY if relevant to the seller's message):
${JSON.stringify(contextSummary)}`;

    try {
      const aiRes = await runAssignedAITask({
        taskKey: 'product_research',
        prompt,
        systemInstruction:
          'You are "Ask With AI", a helpful multi-channel e-commerce assistant. Match the user\'s intent and brevity: if they say "hi", "hello", or make small talk, reply naturally in 1-2 short sentences and ask how you can help on their current page—do NOT dump an unrequested status report or SKU list. Only cite specific SKUs, stock counts, orders, or tickets when relevant to their question. Keep answers concise, use plain human phrasing (never raw snake_case identifiers or markdown asterisks/code fences), and focus on actionable next steps.',
        overrideProviderId: 'gemini',
        overrideModelId: 'gemini-3.1-flash-lite',
      });
      res.json({
        answer: aiRes.text,
        source: 'ai',
        providerName: aiRes.providerName,
        modelId: aiRes.modelId,
        latencyMs: aiRes.latencyMs,
      });
    } catch {
      // Grounded fallback built from live workspace records if external AI call is unavailable
      const lowList = contextSummary.inventorySummary.lowOrOutStock
        .map((i) => `${i.sku} (${i.masterStock} left)`)
        .join(', ');
      const openTickets = contextSummary.helpdeskSummary.openOrEscalated
        .map((t) => `${t.ticketNumber}: ${t.subject}`)
        .join('; ');
      const awaiting = contextSummary.ordersSummary.awaitingShipment
        .map((o) => `${o.orderNumber} ($${o.total.toFixed(2)})`)
        .join(', ');

      const fallbackAnswer = [
        `Grounded Workspace Snapshot for "${section}":`,
        activeProduct
          ? `• Active Product: ${activeProduct.title} (${activeProduct.sku}) — $${activeProduct.sellingPrice.toFixed(2)} target price, score ${activeProduct.opportunityScore}/100.`
          : null,
        lowList ? `• Inventory Alerts: Restock needed on ${lowList}.` : '• Inventory: All tracked SKUs are adequately stocked.',
        awaiting ? `• Orders Awaiting Shipment: ${awaiting}.` : '• Orders: No pending shipments in queue.',
        openTickets ? `• Open Helpdesk Cases: ${openTickets}.` : '• Helpdesk: No open buyer escalations.',
        `• Recommendation for "${question.trim()}": Prioritize clearing open shipments/tickets first, keep channel stock buffers at >=2 units, and review margins in Profit Calculator before cross-listing.`,
      ]
        .filter(Boolean)
        .join('\n');

      res.json({
        answer: fallbackAnswer,
        source: 'workspace_grounded',
        providerName: 'Workspace Intelligence',
        modelId: 'local-grounded',
        latencyMs: 12,
      });
    }
  });

  app.post('/api/ai/compare', async (req, res) => {
    const { targets, prompt, systemInstruction, taskKey, userConfirmed } = req.body as {
      targets?: Array<{ providerId: string; modelId: string }>;
      prompt?: string;
      systemInstruction?: string;
      taskKey?: AITaskKey;
      userConfirmed?: boolean;
    };
    if (!userConfirmed) {
      res.status(400).json({ error: 'Explicit user confirmation is required before running multi-model comparison.' });
      return;
    }
    if (!Array.isArray(targets) || targets.length < 2 || !prompt?.trim()) {
      res.status(400).json({ error: 'Select at least 2 models and provide a prompt.' });
      return;
    }
    try {
      const results = await compareAIModels({
        targets,
        prompt: prompt.trim(),
        systemInstruction: systemInstruction || 'You are a concise e-commerce optimization specialist.',
        taskKey: taskKey || 'product_research',
      });
      logActivity('ai', `Multi-model comparison (${targets.length} models)`, `Compared ${targets.map((t) => t.modelId).join(', ')}.`);
      res.json({ results });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Comparison failed' });
    }
  });

  // Listing Generator routes
  app.post('/api/listings/generate', async (req, res) => {
    const { productId, marketplaceId, country, language, mode } = req.body as {
      productId?: string;
      marketplaceId?: string;
      country?: string;
      language?: string;
      mode?: 'ai' | 'structured';
    };
    if (!productId || !marketplaceId) {
      res.status(400).json({ error: 'productId and marketplaceId are required' });
      return;
    }
    const row = db.prepare('SELECT payload FROM products WHERE id = ?').get(productId) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    const product = JSON.parse(row.payload) as ProductRecord;
    const feeDefaults = getMarketplaceFeeDefaults(marketplaceId);
    const lang = language || 'en';
    const targetCountry = country || product.targetCountry;

    if (mode === 'structured') {
      const rawTitle = `${product.title} - ${product.category} (${targetCountry})`;
      const seoTitle = rawTitle.slice(0, feeDefaults.titleMaxChars);
      const draft: ListingDraft = {
        id: `draft-${Date.now()}`,
        productId: product.id,
        marketplaceId,
        country: targetCountry,
        language: lang,
        seoTitle,
        bulletPoints: [
          `Category-verified ${product.category} specification: ${Object.entries(product.specifications).map(([k, v]) => `${k}: ${v}`).slice(0, 2).join(', ') || 'Commercial grade finish'}`,
          `Prepared for ${marketplaceId.toUpperCase()} (${targetCountry}) compliance with max ${feeDefaults.titleMaxChars}-character title formatting`,
          `Transparent landed economics modeled at $${product.sellingPrice.toFixed(2)} retail target`,
        ],
        descriptionHtmlSafe: `${product.title}. ${product.researchNotes?.demandSummary || ''} Specifications: ${Object.entries(product.specifications).map(([k, v]) => `${k}: ${v}`).join('; ')}.`,
        tags: product.keywords.slice(0, feeDefaults.maxTags),
        suggestedPrice: product.sellingPrice,
        publishAuthorized: false,
        status: 'draft',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      db.prepare(
        'INSERT INTO listing_drafts (id, product_id, marketplace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
      ).run(draft.id, draft.productId, draft.marketplaceId, draft.updatedAt, JSON.stringify(draft));
      logActivity('listing', `Generated structured draft for ${product.sku}`, `Marketplace: ${marketplaceId} (${lang}).`);
      res.json({ draft, source: 'structured' });
      return;
    }

    // AI generation mode
    const taskKey: AITaskKey = lang !== 'en' ? 'multilingual_content' : 'product_description';
    const prompt = `Generate an optimized e-commerce listing in JSON format ONLY (no markdown fences) for:
Product: ${product.title}
Category: ${product.category}
Marketplace: ${marketplaceId} (Max SEO title characters: ${feeDefaults.titleMaxChars}, Max tags: ${feeDefaults.maxTags})
Target Country: ${targetCountry}
Language code: ${lang}
Specifications: ${JSON.stringify(product.specifications)}
Keywords: ${product.keywords.join(', ')}

Return strictly valid JSON with keys:
{
  "seoTitle": "string within ${feeDefaults.titleMaxChars} chars",
  "bulletPoints": ["4 concise bullet points"],
  "descriptionHtmlSafe": "plain text 2-paragraph commercial description without HTML tags",
  "tags": ["up to ${feeDefaults.maxTags} search keywords"]
}`;

    try {
      const aiRes = await runAssignedAITask({
        taskKey,
        prompt,
        systemInstruction:
          'You are an expert e-commerce copywriter. Return ONLY valid JSON matching the requested schema.',
      });

      const cleaned = aiRes.text
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      const parsed = JSON.parse(cleaned) as {
        seoTitle?: string;
        bulletPoints?: string[];
        descriptionHtmlSafe?: string;
        tags?: string[];
      };

      const now = new Date().toISOString();
      const draft: ListingDraft = {
        id: `draft-${Date.now()}`,
        productId: product.id,
        marketplaceId,
        country: targetCountry,
        language: lang,
        seoTitle: (parsed.seoTitle || product.title).slice(0, feeDefaults.titleMaxChars),
        bulletPoints: Array.isArray(parsed.bulletPoints) ? parsed.bulletPoints.slice(0, 6) : [],
        descriptionHtmlSafe: parsed.descriptionHtmlSafe || product.title,
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, feeDefaults.maxTags) : product.keywords.slice(0, feeDefaults.maxTags),
        suggestedPrice: product.sellingPrice,
        publishAuthorized: false,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      };
      db.prepare(
        'INSERT INTO listing_drafts (id, product_id, marketplace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
      ).run(draft.id, draft.productId, draft.marketplaceId, draft.updatedAt, JSON.stringify(draft));

      logActivity('listing', `AI listing generated for ${product.sku}`, `${aiRes.providerName} (${aiRes.modelId}) for ${marketplaceId}/${lang}.`);
      res.json({ draft, source: 'ai', aiResult: aiRes });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'AI listing generation failed' });
    }
  });

  app.patch('/api/listings/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM listing_drafts WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Listing draft not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as ListingDraft;
    const body = req.body as Partial<ListingDraft>;
    const updated: ListingDraft = {
      ...existing,
      ...body,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    db.prepare('UPDATE listing_drafts SET updated_at = ?, payload = ? WHERE id = ?').run(
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );
    res.json({ draft: updated });
  });

  app.post('/api/listings/:id/authorize-publish', (req, res) => {
    const id = req.params.id;
    const { explicitConfirmation } = req.body as { explicitConfirmation?: boolean };
    if (!explicitConfirmation) {
      res.status(400).json({ error: 'Explicit user confirmation is required.' });
      return;
    }
    const row = db.prepare('SELECT payload FROM listing_drafts WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Listing draft not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as ListingDraft;
    const gate = canAuthorizePublish(existing.marketplaceId);
    if (!gate.allowed) {
      res.status(403).json({ error: gate.reason });
      return;
    }
    existing.publishAuthorized = true;
    existing.status = 'authorized_export';
    existing.updatedAt = new Date().toISOString();
    db.prepare('UPDATE listing_drafts SET updated_at = ?, payload = ? WHERE id = ?').run(
      existing.updatedAt,
      JSON.stringify(existing),
      id
    );
    logActivity('listing', `Authorized draft ${existing.id} for ${existing.marketplaceId}`, 'Explicit seller authorization recorded.');
    res.json({ draft: existing });
  });

  // =========================================================================
  // 3Dsellers Multi-Channel Operations Routes
  // =========================================================================

  // Listing Designer Templates & Bulk Cross-Lister
  app.put('/api/listing-templates/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM listing_templates WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Listing template not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as ListingTemplate;
    const body = req.body as Partial<ListingTemplate>;
    const updated: ListingTemplate = {
      ...existing,
      ...body,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    db.prepare('UPDATE listing_templates SET updated_at = ?, payload = ? WHERE id = ?').run(
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );
    logActivity('listing', `Updated template "${updated.name}"`, `Storefront: ${updated.storeName}`);
    res.json({ template: updated });
  });

  app.post('/api/listings/bulk-cross-list', (req, res) => {
    const { productIds, marketplaceIds, priceMarkupPct = 0, language = 'en' } = req.body as {
      productIds?: string[];
      marketplaceIds?: string[];
      priceMarkupPct?: number;
      language?: string;
    };
    if (!Array.isArray(productIds) || productIds.length === 0 || !Array.isArray(marketplaceIds) || marketplaceIds.length === 0) {
      res.status(400).json({ error: 'Select at least one product and one target marketplace.' });
      return;
    }
    const now = new Date().toISOString();
    const created: ListingDraft[] = [];
    const insertDraft = db.prepare(
      'INSERT INTO listing_drafts (id, product_id, marketplace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
    );
    for (const pid of productIds) {
      const pRow = db.prepare('SELECT payload FROM products WHERE id = ?').get(pid) as
        | { payload: string }
        | undefined;
      if (!pRow) continue;
      const product = JSON.parse(pRow.payload) as ProductRecord;
      for (const mid of marketplaceIds) {
        const feeDefaults = getMarketplaceFeeDefaults(mid);
        const adjustedPrice = Number((product.sellingPrice * (1 + Number(priceMarkupPct) / 100)).toFixed(2));
        const draft: ListingDraft = {
          id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          productId: product.id,
          marketplaceId: mid,
          country: product.targetCountry,
          language,
          seoTitle: `${product.title} - ${product.category}`.slice(0, feeDefaults.titleMaxChars),
          bulletPoints: [
            ...Object.entries(product.specifications)
              .slice(0, 3)
              .map(([k, v]) => `${k}: ${v}`),
            `Cross-listed for ${mid.toUpperCase()} (${product.targetCountry}) with channel price rule ${priceMarkupPct >= 0 ? '+' : ''}${priceMarkupPct}%`,
          ],
          descriptionHtmlSafe: `${product.title}. ${product.researchNotes?.demandSummary || ''}`,
          tags: product.keywords.slice(0, feeDefaults.maxTags),
          suggestedPrice: adjustedPrice,
          publishAuthorized: false,
          status: 'draft',
          createdAt: now,
          updatedAt: now,
        };
        insertDraft.run(draft.id, draft.productId, draft.marketplaceId, draft.updatedAt, JSON.stringify(draft));
        created.push(draft);
      }
    }
    logActivity(
      'listing',
      `Bulk cross-listed ${created.length} channel drafts`,
      `${productIds.length} products across ${marketplaceIds.join(', ')} (${priceMarkupPct >= 0 ? '+' : ''}${priceMarkupPct}% price rule).`
    );
    res.json({ createdCount: created.length, drafts: created });
  });

  // Inventory Sync Routes
  const recomputeInventory = (item: InventoryItem): InventoryItem => {
    const now = new Date().toISOString();
    const available = Math.max(0, item.masterStock - item.bufferQty);
    const channels = item.channels.map((ch) => ({
      ...ch,
      syncedQty: item.syncEnabled ? available : ch.syncedQty,
      active: item.autoPauseWhenZero && available === 0 ? false : ch.active,
      lastSyncedAt: item.syncEnabled ? now : ch.lastSyncedAt,
    }));
    const syncStatus: InventoryItem['syncStatus'] =
      available === 0
        ? 'out_of_stock'
        : item.masterStock <= item.lowStockThreshold
          ? 'low_stock'
          : item.syncEnabled
            ? 'synced'
            : 'needs_sync';
    return { ...item, channels, syncStatus, updatedAt: now };
  };

  app.patch('/api/inventory/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM inventory_items WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as InventoryItem;
    const body = req.body as Partial<InventoryItem>;
    const merged: InventoryItem = {
      ...existing,
      ...body,
      id: existing.id,
      masterStock: Math.max(0, Number(body.masterStock ?? existing.masterStock)),
      bufferQty: Math.max(0, Number(body.bufferQty ?? existing.bufferQty)),
      lowStockThreshold: Math.max(0, Number(body.lowStockThreshold ?? existing.lowStockThreshold)),
    };
    const updated = recomputeInventory(merged);
    db.prepare('UPDATE inventory_items SET updated_at = ?, payload = ? WHERE id = ?').run(
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );
    logActivity('inventory', `Updated stock for ${updated.sku}`, `Master stock: ${updated.masterStock}, available on channels: ${Math.max(0, updated.masterStock - updated.bufferQty)}.`);
    res.json({ item: updated });
  });

  app.post('/api/inventory/:id/sync', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM inventory_items WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as InventoryItem;
    const updated = recomputeInventory({ ...existing, syncEnabled: true });
    db.prepare('UPDATE inventory_items SET updated_at = ?, payload = ? WHERE id = ?').run(
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );
    logActivity('inventory', `Synced ${updated.sku} across ${updated.channels.length} channels`, `Broadcast available qty ${Math.max(0, updated.masterStock - updated.bufferQty)}.`);
    res.json({ item: updated });
  });

  app.post('/api/inventory/:id/simulate-sale', (req, res) => {
    const id = req.params.id;
    const { marketplaceId = 'ebay', quantity = 1 } = req.body as {
      marketplaceId?: string;
      quantity?: number;
    };
    const row = db.prepare('SELECT payload FROM inventory_items WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Inventory item not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as InventoryItem;
    const qty = Math.max(1, Number(quantity) || 1);
    const nextStock = Math.max(0, existing.masterStock - qty);
    const updated = recomputeInventory({ ...existing, masterStock: nextStock, syncEnabled: true });
    db.prepare('UPDATE inventory_items SET updated_at = ?, payload = ? WHERE id = ?').run(
      updated.updatedAt,
      JSON.stringify(updated),
      id
    );
    // Increment automation rule execution counter if present
    const ruleRow = db.prepare('SELECT payload FROM automation_rules WHERE id = ?').get('rule-stock-sync') as
      | { payload: string }
      | undefined;
    if (ruleRow) {
      const rule = JSON.parse(ruleRow.payload) as AutomationRule;
      rule.executionsCount += 1;
      rule.lastExecutedAt = updated.updatedAt;
      db.prepare('UPDATE automation_rules SET payload = ? WHERE id = ?').run(JSON.stringify(rule), rule.id);
    }
    logActivity(
      'inventory',
      `Channel sale synced for ${updated.sku}`,
      `-${qty} unit on ${marketplaceId.toUpperCase()} -> pushed qty ${Math.max(0, updated.masterStock - updated.bufferQty)} to all active channels.`
    );
    res.json({ item: updated });
  });

  app.post('/api/inventory/import-csv', (req, res) => {
    const { rows } = req.body as {
      rows?: Array<{ sku: string; stock?: number; warehouseLocation?: string }>;
    };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Provide at least one CSV row with sku.' });
      return;
    }
    let updatedCount = 0;
    for (const r of rows) {
      if (!r.sku?.trim()) continue;
      const existingRow = db.prepare('SELECT id, payload FROM inventory_items WHERE sku = ?').get(r.sku.trim()) as
        | { id: string; payload: string }
        | undefined;
      if (!existingRow) continue;
      const item = JSON.parse(existingRow.payload) as InventoryItem;
      const next = recomputeInventory({
        ...item,
        masterStock: r.stock !== undefined ? Math.max(0, Number(r.stock)) : item.masterStock,
        warehouseLocation: r.warehouseLocation?.trim() || item.warehouseLocation,
      });
      db.prepare('UPDATE inventory_items SET updated_at = ?, payload = ? WHERE id = ?').run(
        next.updatedAt,
        JSON.stringify(next),
        existingRow.id
      );
      updatedCount += 1;
    }
    logActivity('inventory', `CSV inventory import applied`, `Updated ${updatedCount} SKUs and synced channel quantities.`);
    res.json({ updatedCount });
  });

  // Unified Orders & Shipping Calculator Routes
  app.post('/api/shipping/calculate', (req, res) => {
    const { weightOz = 16, lengthIn = 10, widthIn = 8, heightIn = 4, zone = 'domestic' } = req.body as {
      weightOz?: number;
      lengthIn?: number;
      widthIn?: number;
      heightIn?: number;
      zone?: 'domestic' | 'regional' | 'international';
    };
    const wt = Math.max(1, Number(weightOz) || 16);
    const dimWeightOz = Math.ceil(((Number(lengthIn) || 10) * (Number(widthIn) || 8) * (Number(heightIn) || 4)) / 139 * 16);
    const billableOz = Math.max(wt, dimWeightOz);
    const lbs = billableOz / 16;
    const zoneMultiplier = zone === 'international' ? 2.45 : zone === 'regional' ? 1.2 : 1.0;

    const rates = [
      {
        carrier: 'USPS',
        service: 'Ground Advantage',
        estimatedDays: zone === 'international' ? '7-14 days' : '2-5 business days',
        rateUsd: Number(((4.15 + lbs * 0.85) * zoneMultiplier).toFixed(2)),
        recommended: billableOz <= 32,
      },
      {
        carrier: 'USPS',
        service: 'Priority Mail',
        estimatedDays: zone === 'international' ? '6-10 days' : '1-3 business days',
        rateUsd: Number(((7.65 + lbs * 1.15) * zoneMultiplier).toFixed(2)),
        recommended: billableOz > 32 && billableOz <= 64,
      },
      {
        carrier: 'UPS',
        service: 'UPS Ground',
        estimatedDays: zone === 'international' ? '5-9 days' : '1-5 business days',
        rateUsd: Number(((6.95 + lbs * 0.95) * zoneMultiplier).toFixed(2)),
        recommended: billableOz > 64,
      },
      {
        carrier: 'UPS',
        service: 'UPS 2nd Day Air',
        estimatedDays: '2 business days',
        rateUsd: Number(((12.4 + lbs * 1.95) * zoneMultiplier).toFixed(2)),
        recommended: false,
      },
      {
        carrier: 'FedEx',
        service: 'Home Delivery',
        estimatedDays: '1-5 business days',
        rateUsd: Number(((7.3 + lbs * 1.02) * zoneMultiplier).toFixed(2)),
        recommended: false,
      },
      {
        carrier: 'DHL',
        service: 'DHL Express Worldwide',
        estimatedDays: '2-4 business days',
        rateUsd: Number(((18.5 + lbs * 2.65) * (zone === 'international' ? 1.35 : 1.0)).toFixed(2)),
        recommended: zone === 'international',
      },
    ];
    res.json({ billableOz, dimWeightOz, rates });
  });

  app.post('/api/orders/:id/fulfill', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM channel_orders WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as ChannelOrder;
    const body = req.body as {
      status?: ChannelOrder['status'];
      carrier?: string;
      serviceLevel?: string;
      trackingNumber?: string;
      shippingCostPaid?: number;
    };
    const nextStatus = body.status || 'shipped';
    const tracking =
      body.trackingNumber?.trim() ||
      existing.trackingNumber ||
      `TRK${Date.now().toString().slice(-10)}`;
    const now = new Date().toISOString();
    const updated: ChannelOrder = {
      ...existing,
      status: nextStatus,
      carrier: body.carrier || existing.carrier || 'USPS',
      serviceLevel: body.serviceLevel || existing.serviceLevel || 'Priority Mail',
      trackingNumber: tracking,
      shippingCostPaid: body.shippingCostPaid ?? existing.shippingCostPaid ?? 7.85,
      shippedAt: nextStatus === 'shipped' || nextStatus === 'delivered' ? existing.shippedAt || now : existing.shippedAt,
      deliveredAt: nextStatus === 'delivered' ? existing.deliveredAt || now : existing.deliveredAt,
    };
    db.prepare('UPDATE channel_orders SET status = ?, payload = ? WHERE id = ?').run(
      updated.status,
      JSON.stringify(updated),
      id
    );
    logActivity('orders', `Updated order ${updated.orderNumber}`, `Status: ${updated.status} · ${updated.carrier} (${updated.trackingNumber}).`);
    res.json({ order: updated });
  });

  app.post('/api/orders/bulk-fulfill', (req, res) => {
    const { orderIds, status = 'label_printed', carrier = 'USPS', serviceLevel = 'Priority Mail' } = req.body as {
      orderIds?: string[];
      status?: ChannelOrder['status'];
      carrier?: string;
      serviceLevel?: string;
    };
    if (!Array.isArray(orderIds) || orderIds.length === 0) {
      res.status(400).json({ error: 'Select at least one order.' });
      return;
    }
    const now = new Date().toISOString();
    let updatedCount = 0;
    for (const id of orderIds) {
      const row = db.prepare('SELECT payload FROM channel_orders WHERE id = ?').get(id) as
        | { payload: string }
        | undefined;
      if (!row) continue;
      const existing = JSON.parse(row.payload) as ChannelOrder;
      const updated: ChannelOrder = {
        ...existing,
        status,
        carrier: existing.carrier || carrier,
        serviceLevel: existing.serviceLevel || serviceLevel,
        trackingNumber: existing.trackingNumber || `9405${Math.floor(100000000000 + Math.random() * 899999999999)}`,
        shippedAt: status === 'shipped' ? existing.shippedAt || now : existing.shippedAt,
      };
      db.prepare('UPDATE channel_orders SET status = ?, payload = ? WHERE id = ?').run(
        updated.status,
        JSON.stringify(updated),
        id
      );
      updatedCount += 1;
    }
    logActivity('orders', `Bulk fulfillment updated ${updatedCount} orders`, `Action: ${status} via ${carrier}.`);
    res.json({ updatedCount });
  });

  // Multichannel Helpdesk & Resolution Center Routes
  app.post('/api/helpdesk', (req, res) => {
    const body = req.body as Partial<HelpdeskTicket> & { initialMessage?: string };
    if (!body.buyerName?.trim() || !body.subject?.trim()) {
      res.status(400).json({ error: 'Buyer name and subject are required.' });
      return;
    }
    const now = new Date().toISOString();
    const ticket: HelpdeskTicket = {
      id: `tkt-${Date.now()}`,
      ticketNumber: `HD-${Math.floor(4100 + Math.random() * 900)}`,
      marketplaceId: body.marketplaceId || 'ebay',
      marketplaceName: body.marketplaceName || 'eBay Global',
      orderNumber: body.orderNumber?.trim() || undefined,
      buyerName: body.buyerName.trim(),
      buyerHandle: body.buyerHandle?.trim() || body.buyerName.toLowerCase().replace(/\s+/g, '_'),
      subject: body.subject.trim(),
      category: body.category || 'general',
      priority: body.priority || 'normal',
      status: 'open',
      assignedAgent: 'Operations Desk',
      messages: [
        {
          id: `msg-${Date.now()}`,
          sender: 'buyer',
          authorName: body.buyerName.trim(),
          body: body.initialMessage?.trim() || body.subject.trim(),
          createdAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    db.prepare(
      'INSERT INTO helpdesk_tickets (id, ticket_number, status, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
    ).run(ticket.id, ticket.ticketNumber, ticket.status, ticket.updatedAt, JSON.stringify(ticket));
    logActivity('helpdesk', `New helpdesk ticket ${ticket.ticketNumber}`, `${ticket.marketplaceName}: ${ticket.subject}`);
    res.json({ ticket });
  });

  app.post('/api/helpdesk/:id/reply', (req, res) => {
    const id = req.params.id;
    const { body, nextStatus = 'pending_buyer' } = req.body as {
      body?: string;
      nextStatus?: HelpdeskTicket['status'];
    };
    if (!body?.trim()) {
      res.status(400).json({ error: 'Reply message cannot be empty.' });
      return;
    }
    const row = db.prepare('SELECT payload FROM helpdesk_tickets WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const ticket = JSON.parse(row.payload) as HelpdeskTicket;
    const now = new Date().toISOString();
    ticket.messages.push({
      id: `msg-${Date.now()}`,
      sender: 'seller',
      authorName: 'Operations Desk',
      body: body.trim(),
      createdAt: now,
    });
    ticket.status = nextStatus;
    ticket.updatedAt = now;
    db.prepare('UPDATE helpdesk_tickets SET status = ?, updated_at = ?, payload = ? WHERE id = ?').run(
      ticket.status,
      ticket.updatedAt,
      JSON.stringify(ticket),
      id
    );
    logActivity('helpdesk', `Replied to ${ticket.ticketNumber}`, `Sent ${ticket.marketplaceName} message to ${ticket.buyerName}.`);
    res.json({ ticket });
  });

  app.post('/api/helpdesk/:id/ai-draft', async (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM helpdesk_tickets WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const ticket = JSON.parse(row.payload) as HelpdeskTicket;
    const latestBuyerMsg = [...ticket.messages].reverse().find((m) => m.sender === 'buyer')?.body || ticket.subject;
    const prompt = `Draft a concise, empathetic, marketplace-compliant customer support reply (max 90 words) for:
Marketplace: ${ticket.marketplaceName}
Buyer: ${ticket.buyerName}
Order Number: ${ticket.orderNumber || 'N/A'}
Category: ${ticket.category}
Subject: ${ticket.subject}
Latest Buyer Message: ${latestBuyerMsg}

Return only the plain-text reply ready to send.`;

    try {
      const aiRes = await runAssignedAITask({
        taskKey: 'product_description',
        prompt,
        systemInstruction: 'You are a polite, solution-oriented e-commerce customer support specialist.',
        overrideProviderId: 'gemini',
        overrideModelId: 'gemini-3.1-flash-lite',
      });
      res.json({ draft: aiRes.text, source: 'ai', modelId: aiRes.modelId });
    } catch {
      const fallback = `Hi ${ticket.buyerName},\n\nThank you for reaching out regarding ${ticket.orderNumber ? `order ${ticket.orderNumber}` : 'your inquiry'} on ${ticket.marketplaceName}. We have reviewed your message about "${ticket.subject}" and are taking care of this right away. Please let us know if you have any preferred resolution—we're happy to help!\n\nBest regards,\nCustomer Operations Team`;
      res.json({ draft: fallback, source: 'template' });
    }
  });

  app.post('/api/helpdesk/:id/resolve', (req, res) => {
    const id = req.params.id;
    const { outcome = 'Resolved with buyer confirmation', note } = req.body as {
      outcome?: string;
      note?: string;
    };
    const row = db.prepare('SELECT payload FROM helpdesk_tickets WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    const ticket = JSON.parse(row.payload) as HelpdeskTicket;
    const now = new Date().toISOString();
    ticket.status = 'resolved';
    ticket.resolutionOutcome = outcome;
    ticket.updatedAt = now;
    ticket.messages.push({
      id: `msg-${Date.now()}`,
      sender: 'system',
      authorName: 'Resolution Center',
      body: `Case closed: ${outcome}${note ? ` — ${note}` : ''}`,
      createdAt: now,
    });
    db.prepare('UPDATE helpdesk_tickets SET status = ?, updated_at = ?, payload = ? WHERE id = ?').run(
      ticket.status,
      ticket.updatedAt,
      JSON.stringify(ticket),
      id
    );
    logActivity('helpdesk', `Resolved case ${ticket.ticketNumber}`, outcome);
    res.json({ ticket });
  });

  // Feedback Reminder Campaigns & Automation Rules Routes
  app.put('/api/feedback/campaigns/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM feedback_campaigns WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Feedback campaign not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as FeedbackCampaign;
    const body = req.body as Partial<FeedbackCampaign>;
    const updated: FeedbackCampaign = {
      ...existing,
      ...body,
      id: existing.id,
      delayDaysAfterDelivery: Math.max(0, Math.min(30, Number(body.delayDaysAfterDelivery ?? existing.delayDaysAfterDelivery))),
      updatedAt: new Date().toISOString(),
    };
    db.prepare('UPDATE feedback_campaigns SET payload = ? WHERE id = ?').run(JSON.stringify(updated), id);
    logActivity('automation', `Updated feedback campaign "${updated.name}"`, `Enabled: ${updated.enabled}, delay: ${updated.delayDaysAfterDelivery}d.`);
    res.json({ campaign: updated });
  });

  app.post('/api/feedback/campaigns/:id/run', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM feedback_campaigns WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Feedback campaign not found' });
      return;
    }
    const campaign = JSON.parse(row.payload) as FeedbackCampaign;
    const orderRows = db.prepare('SELECT payload FROM channel_orders').all() as Array<{ payload: string }>;
    const allOrders = orderRows.map((r) => JSON.parse(r.payload) as ChannelOrder);
    const eligible = allOrders.filter((o) => {
      if (o.marketplaceId !== campaign.marketplaceId) return false;
      if (o.feedbackReminderSent) return false;
      if (campaign.excludeDisputedOrders && o.status === 'return_requested') return false;
      return o.status === 'delivered' || o.status === 'shipped';
    });

    const now = new Date().toISOString();
    const sentLogs: FeedbackLog[] = [];
    const insertLog = db.prepare('INSERT INTO feedback_logs (id, sent_at, payload) VALUES (?, ?, ?)');
    for (const o of eligible) {
      const productTitle = o.items[0]?.title || 'your recent purchase';
      const rendered = campaign.messageTemplate
        .replace(/\{\{buyer_name\}\}/g, o.buyerName)
        .replace(/\{\{order_id\}\}/g, o.orderNumber)
        .replace(/\{\{product_title\}\}/g, productTitle);
      const logEntry: FeedbackLog = {
        id: `flog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        campaignId: campaign.id,
        orderNumber: o.orderNumber,
        buyerName: o.buyerName,
        marketplaceId: o.marketplaceId,
        renderedMessage: rendered,
        status: 'sent',
        sentAt: now,
      };
      insertLog.run(logEntry.id, logEntry.sentAt, JSON.stringify(logEntry));
      sentLogs.push(logEntry);
      o.feedbackReminderSent = true;
      db.prepare('UPDATE channel_orders SET payload = ? WHERE id = ?').run(JSON.stringify(o), o.id);
    }

    campaign.sentCount += sentLogs.length;
    campaign.updatedAt = now;
    db.prepare('UPDATE feedback_campaigns SET payload = ? WHERE id = ?').run(JSON.stringify(campaign), id);
    logActivity(
      'automation',
      `Ran "${campaign.name}"`,
      `Dispatched ${sentLogs.length} personalized feedback reminder(s) for ${campaign.marketplaceId.toUpperCase()}.`
    );
    res.json({ sentCount: sentLogs.length, logs: sentLogs, campaign });
  });

  app.put('/api/automation/rules/:id', (req, res) => {
    const id = req.params.id;
    const row = db.prepare('SELECT payload FROM automation_rules WHERE id = ?').get(id) as
      | { payload: string }
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Automation rule not found' });
      return;
    }
    const existing = JSON.parse(row.payload) as AutomationRule;
    const body = req.body as Partial<AutomationRule>;
    const updated: AutomationRule = {
      ...existing,
      ...body,
      id: existing.id,
    };
    db.prepare('UPDATE automation_rules SET payload = ? WHERE id = ?').run(JSON.stringify(updated), id);
    logActivity('automation', `${updated.enabled ? 'Enabled' : 'Paused'} rule "${updated.name}"`, updated.actionSummary);
    res.json({ rule: updated });
  });

  app.post('/api/automation/rules', (req, res) => {
    const body = req.body as Partial<AutomationRule>;
    if (!body.name?.trim() || !body.actionSummary?.trim()) {
      res.status(400).json({ error: 'Rule name and action summary are required.' });
      return;
    }
    const rule: AutomationRule = {
      id: `rule-${Date.now()}`,
      name: body.name.trim(),
      triggerEvent: body.triggerEvent || 'order_placed',
      conditionSummary: body.conditionSummary?.trim() || 'All matching marketplace events',
      actionSummary: body.actionSummary.trim(),
      marketplaceScope: body.marketplaceScope?.trim() || 'All Channels',
      enabled: body.enabled ?? true,
      executionsCount: 0,
    };
    db.prepare('INSERT INTO automation_rules (id, payload) VALUES (?, ?)').run(rule.id, JSON.stringify(rule));
    logActivity('automation', `Created automation rule "${rule.name}"`, rule.actionSummary);
    res.json({ rule });
  });

  // Settings & safe workspace export
  app.put('/api/settings', (req, res) => {
    const current = getWorkspaceSettings();
    const body = req.body as Partial<AppSettings>;
    const updated: AppSettings = {
      ...current,
      ...body,
      defaultDailyTarget: Math.max(1, Math.min(500, Number(body.defaultDailyTarget ?? current.defaultDailyTarget))),
      globalMonthlyAiBudgetUsd: Math.max(1, Number(body.globalMonthlyAiBudgetUsd ?? current.globalMonthlyAiBudgetUsd)),
    };
    saveWorkspaceSettings(updated);
    logActivity('settings', 'Updated workspace settings', `Daily target: ${updated.defaultDailyTarget}, Publishing lock: ${updated.allowMarketplacePublishing ? 'Unlocked' : 'Locked'}.`);
    res.json({ settings: updated });
  });

  app.get('/api/export', (_req, res) => {
    const productRows = db.prepare('SELECT payload FROM products').all() as Array<{ payload: string }>;
    const cfgRows = db.prepare('SELECT payload FROM discovery_configs').all() as Array<{ payload: string }>;
    const draftRows = db.prepare('SELECT payload FROM listing_drafts').all() as Array<{ payload: string }>;
    res.json({
      exportedAt: new Date().toISOString(),
      note: 'API credentials and vault secrets are intentionally excluded from exports.',
      settings: getWorkspaceSettings(),
      products: productRows.map((r) => JSON.parse(r.payload)),
      discoveryConfigs: cfgRows.map((r) => JSON.parse(r.payload)),
      listingDrafts: draftRows.map((r) => JSON.parse(r.payload)),
    });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Universal Commerce AI Agent listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
