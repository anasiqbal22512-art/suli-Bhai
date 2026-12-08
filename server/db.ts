import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  AI_TASK_DEFINITIONS,
  STANDARD_CATEGORIES,
} from '../src/data/catalogConstants.ts';
import type {
  ActivityEvent,
  AIProviderConfig,
  AITaskAssignment,
  AIUsageLog,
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
  SupplierConnector,
} from '../src/types/commerce.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_PATH = path.join(DATA_DIR, 'commerce.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      opportunity_score INTEGER NOT NULL,
      discovered_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discovery_configs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS marketplaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_providers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_task_assignments (
      task_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id TEXT PRIMARY KEY,
      provider_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS listing_drafts (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      marketplace_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      created_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS encrypted_secrets (
      scope TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      encrypted_value TEXT NOT NULL,
      masked_value TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (scope, entity_id)
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS channel_orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL,
      marketplace_id TEXT NOT NULL,
      status TEXT NOT NULL,
      ordered_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS helpdesk_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback_campaigns (
      id TEXT PRIMARY KEY,
      marketplace_id TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback_logs (
      id TEXT PRIMARY KEY,
      sent_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_rules (
      id TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS listing_templates (
      id TEXT PRIMARY KEY,
      updated_at TEXT NOT NULL,
      payload TEXT NOT NULL
    );
  `);

  dbInstance = db;
  seedInitialData(db);
  seedThreeDsellersData(db);
  return db;
}

function seedInitialData(db: DatabaseSync): void {
  const existingProducts = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as {
    cnt: number;
  };
  if (existingProducts.cnt > 0) return;

  const now = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86400_000).toISOString();

  const initialSettings: AppSettings = {
    workspaceName: 'Global Commerce Operations',
    defaultCurrency: 'USD',
    defaultCountry: 'US',
    defaultDailyTarget: 25,
    allowMarketplacePublishing: false,
    globalMonthlyAiBudgetUsd: 150,
    customCategories: [],
    theme: 'light',
  };
  db.prepare('INSERT OR IGNORE INTO app_settings (key, payload) VALUES (?, ?)').run(
    'workspace',
    JSON.stringify(initialSettings)
  );

  const initialSuppliers: SupplierConnector[] = [
    {
      id: 'cj_dropshipping',
      name: 'CJ Dropshipping',
      type: 'cj_dropshipping',
      enabled: true,
      baseUrl: 'https://developers.cjdropshipping.com/api2.0/v1',
      authHeaderName: 'CJ-Access-Token',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsSearch: true,
        supportsCostLookup: true,
        supportsLiveShipping: true,
        supportsInventory: true,
        supportsSpecs: true,
        supportsOrderSync: false,
      },
      notes: 'Supports catalog search, warehouse stock counts, variant specs, and freight estimation.',
    },
    {
      id: 'aliexpress',
      name: 'AliExpress Open Platform',
      type: 'aliexpress',
      enabled: true,
      baseUrl: 'https://api-sg.aliexpress.com/sync',
      authHeaderName: 'Authorization',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsSearch: true,
        supportsCostLookup: true,
        supportsLiveShipping: true,
        supportsInventory: false,
        supportsSpecs: true,
        supportsOrderSync: false,
      },
      notes: 'Supports product pricing, shipping corridors, and item attributes; real-time SKU stock requires order-level check.',
    },
    {
      id: 'autods',
      name: 'AutoDS',
      type: 'autods',
      enabled: true,
      baseUrl: 'https://api.autods.com/v1',
      authHeaderName: 'X-Api-Key',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsSearch: true,
        supportsCostLookup: true,
        supportsLiveShipping: false,
        supportsInventory: true,
        supportsSpecs: false,
        supportsOrderSync: true,
      },
      notes: 'Supports inventory monitoring, cost sync, and order routing; shipping estimates depend on upstream warehouse.',
    },
  ];

  const insertSupplier = db.prepare(
    'INSERT INTO suppliers (id, name, type, enabled, payload) VALUES (?, ?, ?, ?, ?)'
  );
  for (const s of initialSuppliers) {
    insertSupplier.run(s.id, s.name, s.type, s.enabled ? 1 : 0, JSON.stringify(s));
  }

  const initialMarketplaces: MarketplaceConnector[] = [
    {
      id: 'ebay',
      name: 'eBay Browse & Inventory API',
      type: 'ebay',
      enabled: true,
      publishingEnabled: false,
      countries: ['US', 'UK', 'DE', 'CA', 'AU'],
      defaultFeePct: 13.25,
      baseUrl: 'https://api.ebay.com/buy/browse/v1',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsProductSearch: true,
        supportsPricingTrends: true,
        supportsCategoryFees: true,
        supportsDraftPreparation: true,
        supportsDirectPublish: false,
      },
      policyNote: 'Publishing disabled by default. Requires explicit OAuth seller token and manual per-listing authorization.',
    },
    {
      id: 'amazon',
      name: 'Amazon Selling Partner (SP-API)',
      type: 'amazon',
      enabled: true,
      publishingEnabled: false,
      countries: ['US', 'UK', 'DE', 'CA', 'JP', 'AE'],
      defaultFeePct: 15.0,
      baseUrl: 'https://sellingpartnerapi-na.amazon.com',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsProductSearch: true,
        supportsPricingTrends: true,
        supportsCategoryFees: true,
        supportsDraftPreparation: true,
        supportsDirectPublish: false,
      },
      policyNote: 'Restricted to authorized seller research and fee estimation until SP-API credentials are verified.',
    },
    {
      id: 'etsy',
      name: 'Etsy Open API v3',
      type: 'etsy',
      enabled: true,
      publishingEnabled: false,
      countries: ['US', 'UK', 'DE', 'CA', 'AU'],
      defaultFeePct: 6.5,
      baseUrl: 'https://openapi.etsy.com/v3',
      hasCredentials: false,
      connectionStatus: 'unconfigured',
      capabilities: {
        supportsProductSearch: true,
        supportsPricingTrends: false,
        supportsCategoryFees: true,
        supportsDraftPreparation: true,
        supportsDirectPublish: false,
      },
      policyNote: 'Suitable for handmade, artisan leather, home decor, and personalized goods. Direct publishing disabled by default.',
    },
  ];

  const insertMarketplace = db.prepare(
    'INSERT INTO marketplaces (id, name, type, enabled, payload) VALUES (?, ?, ?, ?, ?)'
  );
  for (const m of initialMarketplaces) {
    insertMarketplace.run(m.id, m.name, m.type, m.enabled ? 1 : 0, JSON.stringify(m));
  }

  const hasGeminiEnv = Boolean(process.env.GEMINI_API_KEY?.trim());
  const initialAIProviders: AIProviderConfig[] = [
    {
      id: 'gemini',
      name: 'Google Gemini',
      type: 'gemini',
      enabled: true,
      isDefault: true,
      isFallback: false,
      baseUrl: 'https://generativelanguage.googleapis.com',
      defaultModel: 'gemini-4-hydrogen',
      availableModels: [
        'gemini-4-hydrogen',
        'gemini-3.1-flash-lite',
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-4-argon',
      ],
      hasCredentials: hasGeminiEnv,
      credentialSource: hasGeminiEnv ? 'server_env' : 'none',
      connectionStatus: hasGeminiEnv ? 'connected' : 'unconfigured',
      monthlySpendLimitUsd: 50,
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    },
    {
      id: 'openai',
      name: 'OpenAI',
      type: 'openai',
      enabled: false,
      isDefault: false,
      isFallback: true,
      baseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      availableModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'o3-mini'],
      hasCredentials: Boolean(process.env.OPENAI_API_KEY?.trim()),
      credentialSource: process.env.OPENAI_API_KEY?.trim() ? 'server_env' : 'none',
      connectionStatus: process.env.OPENAI_API_KEY?.trim() ? 'connected' : 'unconfigured',
      monthlySpendLimitUsd: 40,
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      type: 'anthropic',
      enabled: false,
      isDefault: false,
      isFallback: false,
      baseUrl: 'https://api.anthropic.com/v1',
      defaultModel: 'claude-3-5-sonnet-latest',
      availableModels: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
      hasCredentials: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
      credentialSource: process.env.ANTHROPIC_API_KEY?.trim() ? 'server_env' : 'none',
      connectionStatus: process.env.ANTHROPIC_API_KEY?.trim() ? 'connected' : 'unconfigured',
      monthlySpendLimitUsd: 40,
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      type: 'deepseek',
      enabled: false,
      isDefault: false,
      isFallback: false,
      baseUrl: 'https://api.deepseek.com/v1',
      defaultModel: 'deepseek-chat',
      availableModels: ['deepseek-chat', 'deepseek-reasoner'],
      hasCredentials: Boolean(process.env.DEEPSEEK_API_KEY?.trim()),
      credentialSource: process.env.DEEPSEEK_API_KEY?.trim() ? 'server_env' : 'none',
      connectionStatus: process.env.DEEPSEEK_API_KEY?.trim() ? 'connected' : 'unconfigured',
      monthlySpendLimitUsd: 25,
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    },
    {
      id: 'xai',
      name: 'xAI Grok',
      type: 'xai',
      enabled: false,
      isDefault: false,
      isFallback: false,
      baseUrl: 'https://api.x.ai/v1',
      defaultModel: 'grok-2-latest',
      availableModels: ['grok-2-latest', 'grok-beta'],
      hasCredentials: Boolean(process.env.XAI_API_KEY?.trim()),
      credentialSource: process.env.XAI_API_KEY?.trim() ? 'server_env' : 'none',
      connectionStatus: process.env.XAI_API_KEY?.trim() ? 'connected' : 'unconfigured',
      monthlySpendLimitUsd: 25,
      currentMonthSpendUsd: 0,
      totalTokensUsed: 0,
    },
  ];

  const insertProvider = db.prepare(
    'INSERT INTO ai_providers (id, name, type, enabled, payload) VALUES (?, ?, ?, ?, ?)'
  );
  for (const p of initialAIProviders) {
    insertProvider.run(p.id, p.name, p.type, p.enabled ? 1 : 0, JSON.stringify(p));
  }

  const insertTask = db.prepare(
    'INSERT INTO ai_task_assignments (task_key, payload) VALUES (?, ?)'
  );
  for (const def of AI_TASK_DEFINITIONS) {
    const modelId =
      def.taskKey === 'competition_analysis' || def.taskKey === 'opportunity_analysis'
        ? 'gemini-4-neon'
        : 'gemini-4-hydrogen';
    const assignment: AITaskAssignment = {
      taskKey: def.taskKey,
      label: def.label,
      description: def.description,
      providerId: 'gemini',
      modelId,
    };
    insertTask.run(def.taskKey, JSON.stringify(assignment));
  }

  const initialProducts: ProductRecord[] = [
    {
      id: 'prod-101',
      sku: 'UC-LTH-401',
      title: 'Full-Grain Chestnut Leather Messenger Satchel 15"',
      category: 'Leather Products',
      imageUrl: '/src/assets/images/product_leather_messenger_1795376464219.jpg',
      status: 'shortlisted',
      sellingPrice: 138.0,
      supplierCost: 44.5,
      shippingCost: 11.0,
      packagingCost: 2.5,
      marketplaceFeePct: 6.5,
      paymentFeePct: 3.0,
      adSpendPct: 9.0,
      returnAllowancePct: 2.0,
      customsPct: 4.0,
      estimatedMonthlySales: 420,
      competitionLevel: 'Low',
      opportunityScore: 86,
      targetCountry: 'US',
      primaryMarketplace: 'etsy',
      primarySupplier: 'cj_dropshipping',
      keywords: ['full grain leather bag', 'mens leather satchel', '15 inch laptop messenger', 'brass buckle bag'],
      specifications: {
        Material: 'Vegetable-tanned full-grain cowhide',
        Dimensions: '40 x 29 x 11 cm',
        Hardware: 'Solid brushed brass buckles',
        Weight: '1.35 kg',
      },
      supplierQuotes: [
        {
          supplierId: 'cj_dropshipping',
          supplierName: 'CJ Dropshipping',
          unitCost: 44.5,
          shippingCost: 11.0,
          estimatedDaysMin: 5,
          estimatedDaysMax: 8,
          stockCount: 184,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
        {
          supplierId: 'aliexpress',
          supplierName: 'AliExpress Open Platform',
          unitCost: 47.0,
          shippingCost: 9.5,
          estimatedDaysMin: 9,
          estimatedDaysMax: 15,
          stockCount: null,
          moq: 1,
          currency: 'USD',
          supportsInventory: false,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'etsy',
          marketplaceName: 'Etsy',
          country: 'US',
          avgSellingPrice: 142.0,
          minSellingPrice: 112.0,
          maxSellingPrice: 195.0,
          activeListingsCount: 318,
          estimatedMonthlyDemand: 420,
          competitionLevel: 'Low',
          referralFeePct: 6.5,
        },
        {
          marketplaceId: 'amazon',
          marketplaceName: 'Amazon',
          country: 'US',
          avgSellingPrice: 129.0,
          minSellingPrice: 98.0,
          maxSellingPrice: 179.0,
          activeListingsCount: 890,
          estimatedMonthlyDemand: 510,
          competitionLevel: 'Medium',
          referralFeePct: 15.0,
        },
      ],
      researchNotes: {
        demandSummary: 'Strong year-round gifting and commuter demand with 18% QoQ search growth for vegetable-tanned satchels.',
        competitionSummary: 'Top Etsy listings rely on generic studio shots; brass hardware + padded 15" laptop sleeve differentiates cleanly.',
        riskFactors: ['Leather color batch variance', 'Dimensional weight shipping surcharges on expedited parcels'],
        targetAudience: 'Remote professionals, architects, and gift buyers aged 26-48',
        researchedAt: now,
      },
      discoveredAt: yesterday,
      updatedAt: now,
    },
    {
      id: 'prod-102',
      sku: 'UC-OFF-208',
      title: 'Anodized Aluminum Architectural LED Desk Lamp',
      category: 'Office Supplies',
      imageUrl: '/src/assets/images/product_smart_lamp_1795376463936.jpg',
      status: 'approved',
      sellingPrice: 89.0,
      supplierCost: 26.0,
      shippingCost: 8.5,
      packagingCost: 2.0,
      marketplaceFeePct: 15.0,
      paymentFeePct: 0.0,
      adSpendPct: 10.0,
      returnAllowancePct: 2.5,
      customsPct: 3.5,
      estimatedMonthlySales: 680,
      competitionLevel: 'Medium',
      opportunityScore: 84,
      targetCountry: 'US',
      primaryMarketplace: 'amazon',
      primarySupplier: 'cj_dropshipping',
      keywords: ['architectural desk lamp', 'cri 95 led task light', 'aluminum studio lamp', 'glare free monitor lamp'],
      specifications: {
        Material: 'CNC anodized 6063 aluminum',
        ColorTemp: '2700K - 6000K stepless dimming',
        CRI: 'Ra >= 95',
        Power: 'USB-C PD 18W',
      },
      supplierQuotes: [
        {
          supplierId: 'cj_dropshipping',
          supplierName: 'CJ Dropshipping',
          unitCost: 26.0,
          shippingCost: 8.5,
          estimatedDaysMin: 4,
          estimatedDaysMax: 7,
          stockCount: 540,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
        {
          supplierId: 'autods',
          supplierName: 'AutoDS',
          unitCost: 28.4,
          shippingCost: 7.0,
          estimatedDaysMin: 5,
          estimatedDaysMax: 9,
          stockCount: 310,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: false,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'amazon',
          marketplaceName: 'Amazon',
          country: 'US',
          avgSellingPrice: 91.5,
          minSellingPrice: 68.0,
          maxSellingPrice: 129.0,
          activeListingsCount: 640,
          estimatedMonthlyDemand: 680,
          competitionLevel: 'Medium',
          referralFeePct: 15.0,
        },
      ],
      researchNotes: {
        demandSummary: 'Steady home-office upgrade velocity; high conversion on CRI 95+ eye-care claims.',
        competitionSummary: 'Moderate competition around $79-$99; matte anodized finishes outperform glossy plastics.',
        riskFactors: ['UL/FCC adapter compliance documentation required for Amazon US'],
        targetAudience: 'Designers, software engineers, and home office setups',
        researchedAt: now,
      },
      discoveredAt: yesterday,
      updatedAt: now,
    },
    {
      id: 'prod-103',
      sku: 'UC-HMK-314',
      title: 'Matte Slate Ceramic Pour-Over Coffee Carafe & Dripper Set',
      category: 'Home and Kitchen',
      imageUrl: '/src/assets/images/product_ceramic_pourover_1795376465105.jpg',
      status: 'awaiting_review',
      sellingPrice: 54.0,
      supplierCost: 14.2,
      shippingCost: 6.8,
      packagingCost: 2.2,
      marketplaceFeePct: 13.25,
      paymentFeePct: 0.0,
      adSpendPct: 8.0,
      returnAllowancePct: 3.0,
      customsPct: 3.0,
      estimatedMonthlySales: 520,
      competitionLevel: 'Low',
      opportunityScore: 81,
      targetCountry: 'DE',
      primaryMarketplace: 'ebay',
      primarySupplier: 'aliexpress',
      keywords: ['ceramic pour over set', 'matte black coffee dripper', 'v60 stoneware carafe', 'specialty coffee brewer'],
      specifications: {
        Material: 'High-fired matte stoneware ceramic',
        Capacity: '600 ml carafe',
        FilterType: 'Conical 02 paper filter',
        DishwasherSafe: 'Yes',
      },
      supplierQuotes: [
        {
          supplierId: 'aliexpress',
          supplierName: 'AliExpress Open Platform',
          unitCost: 14.2,
          shippingCost: 6.8,
          estimatedDaysMin: 7,
          estimatedDaysMax: 12,
          stockCount: null,
          moq: 1,
          currency: 'USD',
          supportsInventory: false,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
        {
          supplierId: 'cj_dropshipping',
          supplierName: 'CJ Dropshipping',
          unitCost: 15.8,
          shippingCost: 6.2,
          estimatedDaysMin: 5,
          estimatedDaysMax: 9,
          stockCount: 412,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'ebay',
          marketplaceName: 'eBay',
          country: 'DE',
          avgSellingPrice: 56.0,
          minSellingPrice: 42.0,
          maxSellingPrice: 74.0,
          activeListingsCount: 215,
          estimatedMonthlyDemand: 520,
          competitionLevel: 'Low',
          referralFeePct: 13.25,
        },
      ],
      researchNotes: {
        demandSummary: 'Specialty coffee gear remains resilient across EU and US markets with strong gift bundle potential.',
        competitionSummary: 'Low listing density for coordinated matte slate carafe + dripper sets.',
        riskFactors: ['Fragile ceramic transit protection requires molded pulp insert'],
        targetAudience: 'Home baristas and specialty coffee enthusiasts',
        researchedAt: now,
      },
      discoveredAt: now,
      updatedAt: now,
    },
    {
      id: 'prod-104',
      sku: 'UC-ELC-509',
      title: 'Brushed Steel Hybrid ANC Wireless Studio Headphones',
      category: 'Electronics',
      imageUrl: '/src/assets/images/product_anc_headphones_1795376464336.jpg',
      status: 'awaiting_review',
      sellingPrice: 118.0,
      supplierCost: 46.0,
      shippingCost: 9.0,
      packagingCost: 2.5,
      marketplaceFeePct: 15.0,
      paymentFeePct: 0.0,
      adSpendPct: 14.0,
      returnAllowancePct: 4.5,
      customsPct: 5.0,
      estimatedMonthlySales: 890,
      competitionLevel: 'High',
      opportunityScore: 63,
      targetCountry: 'US',
      primaryMarketplace: 'amazon',
      primarySupplier: 'autods',
      keywords: ['hybrid anc headphones', 'wireless studio headphones', '60h battery bluetooth 5.4', 'multipoint over ear'],
      specifications: {
        Drivers: '40mm beryllium-coated dynamic',
        ANC: '-42dB Hybrid Active Noise Cancellation',
        Battery: '60 hours playback, USB-C fast charge',
        Codec: 'AAC / SBC / LDAC',
      },
      supplierQuotes: [
        {
          supplierId: 'autods',
          supplierName: 'AutoDS',
          unitCost: 46.0,
          shippingCost: 9.0,
          estimatedDaysMin: 4,
          estimatedDaysMax: 7,
          stockCount: 95,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: false,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'amazon',
          marketplaceName: 'Amazon',
          country: 'US',
          avgSellingPrice: 119.0,
          minSellingPrice: 79.0,
          maxSellingPrice: 179.0,
          activeListingsCount: 3420,
          estimatedMonthlyDemand: 890,
          competitionLevel: 'High',
          referralFeePct: 15.0,
        },
      ],
      researchNotes: {
        demandSummary: 'High search volume, but elevated TACoS (14%) and return rates compress net margin.',
        competitionSummary: 'Crowded incumbent space; requires clear acoustic test data or extended warranty positioning.',
        riskFactors: ['High category ad CPCs', 'Lithium battery air-freight restrictions', '4.5% return allowance'],
        targetAudience: 'Commuters and remote workers seeking sub-$130 ANC audio',
        researchedAt: now,
      },
      discoveredAt: now,
      updatedAt: now,
    },
    {
      id: 'prod-105',
      sku: 'UC-TLS-712',
      title: 'Grade-5 Machined Titanium 12-in-1 Pocket Multi-Tool & Carabiner',
      category: 'Tools and Hardware',
      imageUrl: '/src/assets/images/product_titanium_multitool_1795376464098.jpg',
      status: 'shortlisted',
      sellingPrice: 64.0,
      supplierCost: 17.5,
      shippingCost: 4.5,
      packagingCost: 1.5,
      marketplaceFeePct: 13.25,
      paymentFeePct: 0.0,
      adSpendPct: 8.5,
      returnAllowancePct: 1.5,
      customsPct: 3.0,
      estimatedMonthlySales: 560,
      competitionLevel: 'Low',
      opportunityScore: 89,
      targetCountry: 'US',
      primaryMarketplace: 'ebay',
      primarySupplier: 'cj_dropshipping',
      keywords: ['titanium edc multitool', 'cnc pocket tool', 'everyday carry carabiner', '12 in 1 camping tool'],
      specifications: {
        Alloy: 'TC4 Grade-5 Titanium',
        Functions: '12 integrated tools + spring gate carabiner',
        Weight: '78 g',
        Finish: 'Bead-blasted matte titanium',
      },
      supplierQuotes: [
        {
          supplierId: 'cj_dropshipping',
          supplierName: 'CJ Dropshipping',
          unitCost: 17.5,
          shippingCost: 4.5,
          estimatedDaysMin: 4,
          estimatedDaysMax: 7,
          stockCount: 720,
          moq: 1,
          currency: 'USD',
          supportsInventory: true,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'ebay',
          marketplaceName: 'eBay',
          country: 'US',
          avgSellingPrice: 66.0,
          minSellingPrice: 48.0,
          maxSellingPrice: 88.0,
          activeListingsCount: 184,
          estimatedMonthlyDemand: 560,
          competitionLevel: 'Low',
          referralFeePct: 13.25,
        },
      ],
      researchNotes: {
        demandSummary: 'Low parcel weight ($4.50 shipping) and strong EDC enthusiast repeat purchase behavior.',
        competitionSummary: 'Most competitors sell heavier stainless steel clones; genuine TC4 titanium commands 2x price.',
        riskFactors: ['Verify alloy grade via supplier material certificate'],
        targetAudience: 'Outdoor hikers, technicians, and EDC collectors',
        researchedAt: now,
      },
      discoveredAt: now,
      updatedAt: now,
    },
    {
      id: 'prod-106',
      sku: 'UC-PET-804',
      title: 'Steam Mist Self-Cleaning Silicone Pet Grooming Brush',
      category: 'Pet Supplies',
      imageUrl: '',
      status: 'rejected',
      sellingPrice: 24.0,
      supplierCost: 8.2,
      shippingCost: 5.5,
      packagingCost: 1.2,
      marketplaceFeePct: 15.0,
      paymentFeePct: 0.0,
      adSpendPct: 18.0,
      returnAllowancePct: 4.0,
      customsPct: 3.0,
      estimatedMonthlySales: 950,
      competitionLevel: 'High',
      opportunityScore: 44,
      targetCountry: 'UK',
      primaryMarketplace: 'amazon',
      primarySupplier: 'aliexpress',
      keywords: ['steam cat brush', 'self cleaning pet brush', 'deshedding dog mist comb'],
      specifications: {
        Battery: 'USB rechargeable 150mAh',
        Bristles: 'Food-grade rounded silicone',
        Tank: '28ml water mist reservoir',
      },
      supplierQuotes: [
        {
          supplierId: 'aliexpress',
          supplierName: 'AliExpress Open Platform',
          unitCost: 8.2,
          shippingCost: 5.5,
          estimatedDaysMin: 8,
          estimatedDaysMax: 14,
          stockCount: null,
          moq: 1,
          currency: 'USD',
          supportsInventory: false,
          supportsLiveShipping: true,
          lastCheckedAt: now,
        },
      ],
      marketplaceBenchmarks: [
        {
          marketplaceId: 'amazon',
          marketplaceName: 'Amazon',
          country: 'UK',
          avgSellingPrice: 22.99,
          minSellingPrice: 14.99,
          maxSellingPrice: 29.99,
          activeListingsCount: 2400,
          estimatedMonthlyDemand: 950,
          competitionLevel: 'High',
          referralFeePct: 15.0,
        },
      ],
      researchNotes: {
        demandSummary: 'High impulse volume, but price erosion below $24 makes paid acquisition unprofitable.',
        competitionSummary: 'Saturated across Amazon UK and eBay with >2,000 identical generic SKUs.',
        riskFactors: ['Negative net margin after 18% ad spend', 'High price-war pressure'],
        targetAudience: 'Pet owners',
        researchedAt: now,
      },
      discoveredAt: yesterday,
      updatedAt: now,
    },
  ];

  const insertProduct = db.prepare(
    'INSERT INTO products (id, sku, title, category, status, opportunity_score, discovered_at, updated_at, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const p of initialProducts) {
    insertProduct.run(
      p.id,
      p.sku,
      p.title,
      p.category,
      p.status,
      p.opportunityScore,
      p.discoveredAt,
      p.updatedAt,
      JSON.stringify(p)
    );
  }

  const initialDiscoveryConfig: DiscoveryConfig = {
    id: 'cfg-default',
    name: 'Global Multi-Category High-Margin Scan',
    categories: STANDARD_CATEGORIES.slice(0, 6),
    allCategories: true,
    keywords: ['ergonomic', 'titanium', 'minimalist', 'wireless', 'ceramic'],
    dailyTarget: 25,
    minCost: 10,
    maxCost: 80,
    targetCountries: ['US', 'UK', 'DE'],
    targetMarketplaces: ['ebay', 'amazon', 'etsy'],
    minExpectedProfit: 12,
    minNetMarginPct: 22,
    enabledSuppliers: ['cj_dropshipping', 'aliexpress', 'autods'],
    createdAt: now,
  };
  db.prepare(
    'INSERT INTO discovery_configs (id, name, created_at, payload) VALUES (?, ?, ?, ?)'
  ).run(
    initialDiscoveryConfig.id,
    initialDiscoveryConfig.name,
    initialDiscoveryConfig.createdAt,
    JSON.stringify(initialDiscoveryConfig)
  );

  const initialDraft: ListingDraft = {
    id: 'draft-101',
    productId: 'prod-101',
    marketplaceId: 'etsy',
    country: 'US',
    language: 'en',
    seoTitle: 'Full-Grain Chestnut Leather Messenger Bag 15" Laptop Satchel Solid Brass',
    bulletPoints: [
      'Hand-selected vegetable-tanned full-grain chestnut cowhide leather that develops a rich patina',
      'Padded internal 15-inch laptop sleeve with dual front organizer pockets',
      'Heavy-duty solid brushed brass buckles and reinforced shoulder strap pad',
      'Quick-release magnetic snaps concealed beneath traditional buckle straps',
    ],
    descriptionHtmlSafe:
      'Built for daily studio, commute, and travel use, this 15-inch messenger satchel pairs full-grain chestnut cowhide with solid brushed brass hardware. Inside, a dedicated cushioned compartment protects laptops up to 15.6 inches alongside pockets for notebooks, cables, and chargers.',
    tags: [
      'leather messenger bag',
      'full grain satchel',
      '15 inch laptop bag',
      'mens leather briefcase',
      'chestnut leather',
      'brass buckle bag',
      'commuter work bag',
    ],
    suggestedPrice: 138.0,
    publishAuthorized: false,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
  db.prepare(
    'INSERT INTO listing_drafts (id, product_id, marketplace_id, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
  ).run(
    initialDraft.id,
    initialDraft.productId,
    initialDraft.marketplaceId,
    initialDraft.updatedAt,
    JSON.stringify(initialDraft)
  );

  const initialActivities: ActivityEvent[] = [
    {
      id: 'act-1',
      category: 'discovery',
      title: 'Multi-category scan completed',
      detail: 'Evaluated 6 candidate SKUs across Leather Products, Office Supplies, Home & Kitchen, Electronics, and Tools.',
      createdAt: now,
    },
    {
      id: 'act-2',
      category: 'queue',
      title: 'Approved Anodized Aluminum Desk Lamp',
      detail: 'SKU UC-OFF-208 cleared 24.8% net margin threshold on Amazon US.',
      createdAt: now,
    },
    {
      id: 'act-3',
      category: 'marketplace',
      title: 'Publishing safety lock active',
      detail: 'All marketplace direct-publish endpoints remain disabled until explicit seller authorization.',
      createdAt: yesterday,
    },
  ];
  const insertAct = db.prepare(
    'INSERT INTO activity_logs (id, category, created_at, payload) VALUES (?, ?, ?, ?)'
  );
  for (const a of initialActivities) {
    insertAct.run(a.id, a.category, a.createdAt, JSON.stringify(a));
  }
}

export function logActivity(
  category: ActivityEvent['category'],
  title: string,
  detail: string
): ActivityEvent {
  const db = getDb();
  const event: ActivityEvent = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category,
    title,
    detail,
    createdAt: new Date().toISOString(),
  };
  db.prepare(
    'INSERT INTO activity_logs (id, category, created_at, payload) VALUES (?, ?, ?, ?)'
  ).run(event.id, event.category, event.createdAt, JSON.stringify(event));
  return event;
}

export function getWorkspaceSettings(): AppSettings {
  const db = getDb();
  const row = db
    .prepare('SELECT payload FROM app_settings WHERE key = ?')
    .get('workspace') as { payload: string } | undefined;
  if (!row) {
    return {
      workspaceName: 'Global Commerce Operations',
      defaultCurrency: 'USD',
      defaultCountry: 'US',
      defaultDailyTarget: 25,
      allowMarketplacePublishing: false,
      globalMonthlyAiBudgetUsd: 150,
      customCategories: [],
      theme: 'light',
    };
  }
  return JSON.parse(row.payload) as AppSettings;
}

export function saveWorkspaceSettings(settings: AppSettings): AppSettings {
  const db = getDb();
  db.prepare(
    'INSERT OR REPLACE INTO app_settings (key, payload) VALUES (?, ?)'
  ).run('workspace', JSON.stringify(settings));
  return settings;
}

function seedThreeDsellersData(db: DatabaseSync): void {
  const now = new Date().toISOString();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000).toISOString();

  // 1. Seed Inventory Sync items mapped from products
  const invCount = (db.prepare('SELECT COUNT(*) as cnt FROM inventory_items').get() as { cnt: number }).cnt;
  if (invCount === 0) {
    const productRows = db.prepare('SELECT payload FROM products LIMIT 6').all() as Array<{ payload: string }>;
    const products = productRows.map((r) => JSON.parse(r.payload) as ProductRecord);
    const insertInv = db.prepare(
      'INSERT INTO inventory_items (id, sku, updated_at, payload) VALUES (?, ?, ?, ?)'
    );
    const seedStockLevels = [48, 22, 7, 134, 65, 4];
    const seedLocations = ['WH-US-EAST-A1', 'WH-US-EAST-B4', 'WH-US-WEST-C2', 'WH-EU-DE-01', 'WH-US-EAST-A3', 'WH-US-WEST-D1'];

    products.forEach((p, idx) => {
      const masterStock = seedStockLevels[idx] ?? 30;
      const bufferQty = 2;
      const lowStockThreshold = 10;
      const available = Math.max(0, masterStock - bufferQty);
      const item: InventoryItem = {
        id: `inv-${p.id}`,
        productId: p.id,
        sku: p.sku,
        title: p.title,
        imageUrl: p.imageUrl,
        masterStock,
        reservedStock: idx === 0 ? 3 : idx === 2 ? 1 : 0,
        bufferQty,
        lowStockThreshold,
        autoPauseWhenZero: true,
        syncEnabled: true,
        unitCost: p.supplierCost,
        warehouseLocation: seedLocations[idx % seedLocations.length],
        syncStatus:
          available === 0 ? 'out_of_stock' : masterStock <= lowStockThreshold ? 'low_stock' : 'synced',
        updatedAt: now,
        channels: [
          {
            marketplaceId: 'ebay',
            marketplaceName: 'eBay Global',
            channelListingId: `EBAY-${394810 + idx * 113}`,
            listedPrice: p.sellingPrice,
            syncedQty: available,
            active: available > 0,
            priceRulePct: 0,
            lastSyncedAt: hoursAgo(1),
          },
          {
            marketplaceId: 'amazon',
            marketplaceName: 'Amazon SP-API',
            channelListingId: `ASIN-B0${910 + idx * 17}X`,
            listedPrice: Number((p.sellingPrice * 1.05).toFixed(2)),
            syncedQty: available,
            active: available > 0,
            priceRulePct: 5,
            lastSyncedAt: hoursAgo(1),
          },
          {
            marketplaceId: 'etsy',
            marketplaceName: 'Etsy Shop',
            channelListingId: `ETSY-${88210 + idx * 47}`,
            listedPrice: Number((p.sellingPrice * 1.02).toFixed(2)),
            syncedQty: available,
            active: available > 0 && idx < 4,
            priceRulePct: 2,
            lastSyncedAt: hoursAgo(2),
          },
        ],
      };
      insertInv.run(item.id, item.sku, item.updatedAt, JSON.stringify(item));
    });
  }

  // 2. Seed Unified Multi-Channel Orders
  const orderCount = (db.prepare('SELECT COUNT(*) as cnt FROM channel_orders').get() as { cnt: number }).cnt;
  if (orderCount === 0) {
    const initialOrders: ChannelOrder[] = [
      {
        id: 'ord-1001',
        orderNumber: 'EB-29481-0941',
        marketplaceId: 'ebay',
        marketplaceName: 'eBay Global',
        buyerName: 'Marcus Vance',
        buyerEmail: 'mvance.orders@example.com',
        shippingAddress: '742 Evergreen Ave, Austin, TX 78701, US',
        items: [
          { sku: 'UC-LTH-104', title: 'Full-Grain Chestnut Leather Messenger Satchel 15"', quantity: 1, unitPrice: 129.99 },
          { sku: 'UC-TLS-511', title: 'Grade-5 Titanium Pocket Pry Bar Multi-Tool', quantity: 2, unitPrice: 38.5 },
        ],
        isMultiItem: true,
        subtotal: 206.99,
        shippingPaid: 0,
        totalAmount: 206.99,
        status: 'awaiting_shipment',
        weightOz: 46,
        dimensionsIn: '16 x 12 x 5',
        feedbackReminderSent: false,
        orderedAt: hoursAgo(3),
      },
      {
        id: 'ord-1002',
        orderNumber: 'AMZ-114-8829104',
        marketplaceId: 'amazon',
        marketplaceName: 'Amazon SP-API',
        buyerName: 'Elena Rostova',
        buyerEmail: 'erostova.amz@example.com',
        shippingAddress: '1904 Pine Street, Apt 4B, Seattle, WA 98101, US',
        items: [
          { sku: 'UC-OFF-208', title: 'Anodized Aluminum Architectural Smart Desk Lamp', quantity: 1, unitPrice: 82.95 },
        ],
        isMultiItem: false,
        subtotal: 82.95,
        shippingPaid: 6.95,
        totalAmount: 89.9,
        status: 'label_printed',
        carrier: 'UPS',
        serviceLevel: 'UPS Ground',
        trackingNumber: '1Z999AA10123456784',
        weightOz: 38,
        dimensionsIn: '18 x 8 x 6',
        shippingCostPaid: 7.45,
        feedbackReminderSent: false,
        orderedAt: hoursAgo(11),
      },
      {
        id: 'ord-1003',
        orderNumber: 'ETS-3381920',
        marketplaceId: 'etsy',
        marketplaceName: 'Etsy Shop',
        buyerName: 'Claire Dubois',
        buyerEmail: 'cdubois.design@example.com',
        shippingAddress: '88 Mercer St, New York, NY 10012, US',
        items: [
          { sku: 'UC-HOM-315', title: 'Matte Ceramic Pour-Over Coffee Dripper & Carafe Set', quantity: 2, unitPrice: 54.0 },
        ],
        isMultiItem: true,
        subtotal: 108.0,
        shippingPaid: 8.5,
        totalAmount: 116.5,
        status: 'shipped',
        carrier: 'USPS',
        serviceLevel: 'Priority Mail',
        trackingNumber: '9405511899223847109211',
        weightOz: 52,
        dimensionsIn: '12 x 10 x 9',
        shippingCostPaid: 8.9,
        feedbackReminderSent: false,
        orderedAt: daysAgo(2),
        shippedAt: daysAgo(1),
      },
      {
        id: 'ord-1004',
        orderNumber: 'EB-29410-8102',
        marketplaceId: 'ebay',
        marketplaceName: 'eBay Global',
        buyerName: 'Daniel Park',
        buyerEmail: 'dpark.tech@example.com',
        shippingAddress: '450 Mission St, San Francisco, CA 94105, US',
        items: [
          { sku: 'UC-ELC-402', title: 'Hybrid ANC Wireless Over-Ear Studio Headphones', quantity: 1, unitPrice: 94.0 },
        ],
        isMultiItem: false,
        subtotal: 94.0,
        shippingPaid: 0,
        totalAmount: 94.0,
        status: 'delivered',
        carrier: 'USPS',
        serviceLevel: 'Ground Advantage',
        trackingNumber: '9400111899223100481299',
        weightOz: 21,
        dimensionsIn: '10 x 8 x 4',
        shippingCostPaid: 5.4,
        feedbackReminderSent: true,
        orderedAt: daysAgo(6),
        shippedAt: daysAgo(5),
        deliveredAt: daysAgo(2),
      },
      {
        id: 'ord-1005',
        orderNumber: 'AMZ-114-5019283',
        marketplaceId: 'amazon',
        marketplaceName: 'Amazon SP-API',
        buyerName: 'Hannah Abbott',
        buyerEmail: 'habbott@example.com',
        shippingAddress: '215 Boylston St, Boston, MA 02116, US',
        items: [
          { sku: 'UC-HOM-315', title: 'Matte Ceramic Pour-Over Coffee Dripper & Carafe Set', quantity: 1, unitPrice: 56.7 },
        ],
        isMultiItem: false,
        subtotal: 56.7,
        shippingPaid: 0,
        totalAmount: 56.7,
        status: 'return_requested',
        carrier: 'UPS',
        serviceLevel: 'UPS 2nd Day Air',
        trackingNumber: '1Z999AA10198765432',
        weightOz: 28,
        dimensionsIn: '10 x 8 x 8',
        shippingCostPaid: 11.2,
        feedbackReminderSent: false,
        orderedAt: daysAgo(8),
        shippedAt: daysAgo(7),
        deliveredAt: daysAgo(4),
      },
    ];
    const insertOrder = db.prepare(
      'INSERT INTO channel_orders (id, order_number, marketplace_id, status, ordered_at, payload) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const o of initialOrders) {
      insertOrder.run(o.id, o.orderNumber, o.marketplaceId, o.status, o.orderedAt, JSON.stringify(o));
    }
  }

  // 3. Seed Multichannel Helpdesk & Resolution Cases
  const ticketCount = (db.prepare('SELECT COUNT(*) as cnt FROM helpdesk_tickets').get() as { cnt: number }).cnt;
  if (ticketCount === 0) {
    const initialTickets: HelpdeskTicket[] = [
      {
        id: 'tkt-101',
        ticketNumber: 'HD-4091',
        marketplaceId: 'ebay',
        marketplaceName: 'eBay Global',
        orderNumber: 'EB-29481-0941',
        buyerName: 'Marcus Vance',
        buyerHandle: 'mvance_tx',
        subject: 'Can you include gift packaging for the leather satchel?',
        category: 'pre_sale',
        priority: 'high',
        status: 'open',
        assignedAgent: 'Operations Desk',
        createdAt: hoursAgo(2),
        updatedAt: hoursAgo(2),
        messages: [
          {
            id: 'm-1',
            sender: 'buyer',
            authorName: 'Marcus Vance',
            body: 'Hi! Just placed multi-item order EB-29481-0941. Is it possible to ship the leather satchel in a dust bag without a price invoice inside?',
            createdAt: hoursAgo(2),
          },
        ],
      },
      {
        id: 'tkt-102',
        ticketNumber: 'HD-4088',
        marketplaceId: 'amazon',
        marketplaceName: 'Amazon SP-API',
        orderNumber: 'AMZ-114-5019283',
        buyerName: 'Hannah Abbott',
        buyerHandle: 'h_abbott_ma',
        subject: 'Return Case: Outer carafe arrived with hairline chip',
        category: 'damaged',
        priority: 'urgent',
        status: 'escalated',
        assignedAgent: 'Resolution Desk',
        createdAt: daysAgo(1),
        updatedAt: hoursAgo(5),
        messages: [
          {
            id: 'm-2',
            sender: 'buyer',
            authorName: 'Hannah Abbott',
            body: 'The ceramic dripper is perfect, but the glass carafe rim has a small chip from transit. Would prefer a replacement carafe if possible.',
            createdAt: daysAgo(1),
          },
          {
            id: 'm-3',
            sender: 'system',
            authorName: 'Resolution Center',
            body: 'Return request opened on Amazon SP-API. SLA deadline: 24 hours remaining.',
            createdAt: hoursAgo(5),
          },
        ],
      },
      {
        id: 'tkt-103',
        ticketNumber: 'HD-4082',
        marketplaceId: 'etsy',
        marketplaceName: 'Etsy Shop',
        orderNumber: 'ETS-3381920',
        buyerName: 'Claire Dubois',
        buyerHandle: 'clairedubois_nyc',
        subject: 'Tracking scan question for Priority Mail parcel',
        category: 'shipping',
        priority: 'normal',
        status: 'pending_buyer',
        assignedAgent: 'Operations Desk',
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
        messages: [
          {
            id: 'm-4',
            sender: 'buyer',
            authorName: 'Claire Dubois',
            body: 'Hello, when will USPS pick up my order?',
            createdAt: daysAgo(2),
          },
          {
            id: 'm-5',
            sender: 'seller',
            authorName: 'Operations Desk',
            body: 'Hi Claire! Your order shipped via USPS Priority Mail (9405511899223847109211) and is scheduled for delivery tomorrow.',
            createdAt: daysAgo(1),
          },
        ],
      },
    ];
    const insertTicket = db.prepare(
      'INSERT INTO helpdesk_tickets (id, ticket_number, status, updated_at, payload) VALUES (?, ?, ?, ?, ?)'
    );
    for (const t of initialTickets) {
      insertTicket.run(t.id, t.ticketNumber, t.status, t.updatedAt, JSON.stringify(t));
    }
  }

  // 4. Seed Feedback Campaigns & Logs
  const campCount = (db.prepare('SELECT COUNT(*) as cnt FROM feedback_campaigns').get() as { cnt: number }).cnt;
  if (campCount === 0) {
    const initialCampaigns: FeedbackCampaign[] = [
      {
        id: 'fc-ebay-postdelivery',
        name: 'eBay Positive Feedback Follow-Up',
        marketplaceId: 'ebay',
        enabled: true,
        delayDaysAfterDelivery: 3,
        excludeDisputedOrders: true,
        subjectTemplate: 'Quick check-in on your order {{order_id}}',
        messageTemplate:
          'Hi {{buyer_name}}, thank you for ordering {{product_title}}! We hope everything arrived in great condition. If you had a 5-star experience, leaving quick seller feedback really helps our small store. Reply anytime if you need anything!',
        sentCount: 142,
        positiveFeedbackCount: 58,
        updatedAt: now,
      },
      {
        id: 'fc-amazon-review',
        name: 'Amazon Verified Review Request',
        marketplaceId: 'amazon',
        enabled: true,
        delayDaysAfterDelivery: 5,
        excludeDisputedOrders: true,
        subjectTemplate: 'How is your {{product_title}} performing?',
        messageTemplate:
          'Hello {{buyer_name}}, your order {{order_id}} was recently delivered. Should you have any questions about setup or care, reply to this message directly. Otherwise, we appreciate your honest product review!',
        sentCount: 96,
        positiveFeedbackCount: 31,
        updatedAt: now,
      },
      {
        id: 'fc-etsy-thankyou',
        name: 'Etsy Post-Delivery Thank You',
        marketplaceId: 'etsy',
        enabled: false,
        delayDaysAfterDelivery: 4,
        excludeDisputedOrders: true,
        subjectTemplate: 'Thank you for supporting our shop ({{order_id}})',
        messageTemplate:
          'Hi {{buyer_name}}, thank you so much for your order of {{product_title}}. We craft and inspect every piece carefully—let us know if we can assist with anything at all!',
        sentCount: 38,
        positiveFeedbackCount: 19,
        updatedAt: now,
      },
    ];
    const insertCamp = db.prepare(
      'INSERT INTO feedback_campaigns (id, marketplace_id, payload) VALUES (?, ?, ?)'
    );
    for (const c of initialCampaigns) {
      insertCamp.run(c.id, c.marketplaceId, JSON.stringify(c));
    }

    const initialLog: FeedbackLog = {
      id: 'flog-1',
      campaignId: 'fc-ebay-postdelivery',
      orderNumber: 'EB-29410-8102',
      buyerName: 'Daniel Park',
      marketplaceId: 'ebay',
      renderedMessage:
        'Hi Daniel Park, thank you for ordering Hybrid ANC Wireless Over-Ear Studio Headphones! We hope everything arrived in great condition.',
      status: 'converted',
      sentAt: daysAgo(1),
    };
    db.prepare('INSERT INTO feedback_logs (id, sent_at, payload) VALUES (?, ?, ?)').run(
      initialLog.id,
      initialLog.sentAt,
      JSON.stringify(initialLog)
    );
  }

  // 5. Seed Automation Rules
  const ruleCount = (db.prepare('SELECT COUNT(*) as cnt FROM automation_rules').get() as { cnt: number }).cnt;
  if (ruleCount === 0) {
    const initialRules: AutomationRule[] = [
      {
        id: 'rule-stock-sync',
        name: 'Real-Time Cross-Channel Stock Sync',
        triggerEvent: 'order_placed',
        conditionSummary: 'Any order placed on eBay, Amazon, or Etsy',
        actionSummary: 'Decrement master SKU stock and push updated qty (minus buffer) to all channels',
        marketplaceScope: 'All Channels',
        enabled: true,
        executionsCount: 284,
        lastExecutedAt: hoursAgo(3),
      },
      {
        id: 'rule-zero-pause',
        name: 'Zero-Stock Oversell Guard',
        triggerEvent: 'stock_low',
        conditionSummary: 'Available stock reaches 0 after safety buffer',
        actionSummary: 'Pause active marketplace listings automatically to prevent overselling penalties',
        marketplaceScope: 'eBay + Amazon + Etsy',
        enabled: true,
        executionsCount: 19,
        lastExecutedAt: daysAgo(1),
      },
      {
        id: 'rule-ship-notify',
        name: 'Tracking & Carrier Dispatch Notice',
        triggerEvent: 'order_shipped',
        conditionSummary: 'Tracking number assigned & label printed',
        actionSummary: 'Push tracking to marketplace API and send buyer dispatch notification',
        marketplaceScope: 'All Channels',
        enabled: true,
        executionsCount: 215,
        lastExecutedAt: daysAgo(1),
      },
      {
        id: 'rule-multi-item-tag',
        name: 'Multi-Item Fulfillment Highlighter',
        triggerEvent: 'order_placed',
        conditionSummary: 'Order line items > 1 or total units >= 2',
        actionSummary: 'Flag order as Multi-Item for combined pick-list & box verification',
        marketplaceScope: 'All Channels',
        enabled: true,
        executionsCount: 47,
        lastExecutedAt: hoursAgo(3),
      },
    ];
    const insertRule = db.prepare('INSERT INTO automation_rules (id, payload) VALUES (?, ?)');
    for (const r of initialRules) {
      insertRule.run(r.id, JSON.stringify(r));
    }
  }

  // 6. Seed HTML Listing Designer Templates
  const tplCount = (db.prepare('SELECT COUNT(*) as cnt FROM listing_templates').get() as { cnt: number }).cnt;
  if (tplCount === 0) {
    const initialTemplates: ListingTemplate[] = [
      {
        id: 'tpl-minimal-storefront',
        name: 'Clean Minimalist Storefront',
        styleId: 'minimal_storefront',
        storeName: 'Global Commerce Flagship',
        accentColor: '#0F766E',
        bannerHeadline: 'Fast Dispatch · Inspected Quality · 30-Day Returns',
        shippingPolicy: 'Same-day dispatch on orders placed before 2:00 PM EST with tracked insured delivery.',
        returnPolicy: 'Hassle-free 30-day returns in original packaging with prepaid return label support.',
        paymentPolicy: 'Managed marketplace checkout supporting all major cards, Apple Pay, and PayPal.',
        warrantyText: '1-Year Manufacturer & Seller Quality Assurance included on every order.',
        showCrossPromo: true,
        updatedAt: now,
      },
      {
        id: 'tpl-tech-specs',
        name: 'Technical Spec Showcase',
        styleId: 'tech_specs',
        storeName: 'Precision Gear Direct',
        accentColor: '#1E293B',
        bannerHeadline: 'Verified Specifications · Tested Hardware · Pro Support',
        shippingPolicy: 'Protective foam packaging shipped via UPS Ground or USPS Priority Mail with tracking.',
        returnPolicy: '30-day satisfaction guarantee plus instant replacement for transit defects.',
        paymentPolicy: 'Encrypted marketplace checkout with instant order confirmation.',
        warrantyText: '24-month limited hardware replacement coverage.',
        showCrossPromo: true,
        updatedAt: now,
      },
      {
        id: 'tpl-artisan-heritage',
        name: 'Artisan & Heritage Brand',
        styleId: 'artisan_heritage',
        storeName: 'Atelier & Craft Goods',
        accentColor: '#9A3412',
        bannerHeadline: 'Small-Batch Craftsmanship · Gift-Ready Packaging',
        shippingPolicy: 'Wrapped in protective dust-bag packaging and dispatched within 24 hours.',
        returnPolicy: 'Complimentary 30-day exchanges and returns.',
        paymentPolicy: 'All marketplace payment methods accepted securely.',
        warrantyText: 'Hand-inspected stitching, finish, and materials guarantee.',
        showCrossPromo: true,
        updatedAt: now,
      },
    ];
    const insertTpl = db.prepare(
      'INSERT INTO listing_templates (id, updated_at, payload) VALUES (?, ?, ?)'
    );
    for (const t of initialTemplates) {
      insertTpl.run(t.id, t.updatedAt, JSON.stringify(t));
    }
  }
}
