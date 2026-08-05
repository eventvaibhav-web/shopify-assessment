try { require("dotenv").config(); } catch (_) {}

const SHOPIFY_STORE = process.env.SHOPIFY_STORE;
const SHOPIFY_TOKEN = process.env.SHOPIFY_TOKEN;
const DATAVERSE_URL = process.env.DATAVERSE_URL; // no trailing slash
const AZURE_TENANT_ID = process.env.AZURE_TENANT_ID;
const AZURE_CLIENT_ID = process.env.AZURE_CLIENT_ID;
const AZURE_CLIENT_SECRET = process.env.AZURE_CLIENT_SECRET;

const SHOPIFY_API_VERSION = "2026-07";
const DATAVERSE_API = `${DATAVERSE_URL}/api/data/v9.2`;

function assertConfig() {
  const missing = [
    "SHOPIFY_STORE", "SHOPIFY_TOKEN", "DATAVERSE_URL",
    "AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET",
  ].filter((k) => !process.env[k]);
  if (missing.length) {
    console.error("Missing env vars:", missing.join(", "));
    process.exit(1);
  }
}

// 1. READ FROM SHOPIFY

async function shopifyGraphQL(query) {
  const res = await fetch(
    `https://${SHOPIFY_STORE}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": SHOPIFY_TOKEN,
      },
      body: JSON.stringify({ query }),
    },
  );
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

async function getShopifyCustomers() {
  const data = await shopifyGraphQL(`
    query {
      customers(first: 20) {
        edges {
          node {
            id
            firstName
            lastName
            email
            phone
          }
        }
      }
    }
  `);
  return data.customers.edges.map((e) => e.node);
}

async function getShopifyOrders() {
  const data = await shopifyGraphQL(`
    query {
      orders(first: 20) {
        edges {
          node {
            id
            name
            totalPriceSet { shopMoney { amount currencyCode } }
            customer { email firstName lastName }
          }
        }
      }
    }
  `);
  return data.orders.edges.map((e) => e.node);
}

// 2. DATAVERSE AUTH

async function getDataverseToken() {
  const res = await fetch(
    `https://login.microsoftonline.com/${AZURE_TENANT_ID}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: AZURE_CLIENT_ID,
        client_secret: AZURE_CLIENT_SECRET,
        grant_type: "client_credentials",
        scope: `${DATAVERSE_URL}/.default`,
      }),
    },
  );
  const json = await res.json();
  if (!json.access_token) {
    throw new Error("Dataverse token failed: " + JSON.stringify(json));
  }
  return json.access_token;
}

function dvHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    "OData-MaxVersion": "4.0",
    "OData-Version": "4.0",
    Prefer: "return=representation",
  };
}

// 3. WRITE TO DATAVERSE 

async function createContact(token, customer) {
  const body = {
    firstname: customer.firstName || "Shopify",
    lastname: customer.lastName || "Customer",
    emailaddress1: customer.email || undefined,
    telephone1: customer.phone || undefined,
  };
  const res = await fetch(`${DATAVERSE_API}/contacts`, {
    method: "POST",
    headers: dvHeaders(token),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`contact create ${res.status}: ${await res.text()}`);
  }
  const created = await res.json();
  return created.contactid;
}


async function createSalesOrder(token, order, contactId) {
  const amount = Number(order.totalPriceSet?.shopMoney?.amount || 0);
  const body = {
    name: order.name || "Shopify Order",
    totalamount: amount,
  };
  if (contactId) {
    body["customerid_contact@odata.bind"] = `/contacts(${contactId})`;
  }
  const res = await fetch(`${DATAVERSE_API}/salesorders`, {
    method: "POST",
    headers: dvHeaders(token),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`salesorder create ${res.status}: ${await res.text()}`);
  }
  const created = await res.json();
  return created.salesorderid;
}

// 4. MAIN

async function main() {
  assertConfig();

  console.log("→ Fetching data from Shopify...");
  const [customers, orders] = await Promise.all([
    getShopifyCustomers(),
    getShopifyOrders(),
  ]);
  console.log(`  Found ${customers.length} customers, ${orders.length} orders.`);

  console.log("Getting Dataverse access token...");
  const token = await getDataverseToken();
  console.log("  Token OK.");

  // Sync customers 
  const emailToContactId = {};
  console.log("Syncing customers to Dynamics contacts...");
  for (const c of customers) {
    try {
      const id = await createContact(token, c);
      if (c.email) emailToContactId[c.email.toLowerCase()] = id;
      console.log(`contact: ${c.firstName || ""} ${c.lastName || ""} (${c.email || "no email"})`);
    } catch (err) {
      console.log(`contact failed for ${c.email}: ${err.message}`);
    }
  }

  // Sync orders
  console.log("Syncing orders to Dynamics sales orders (best-effort)...");
  for (const o of orders) {
    const email = o.customer?.email?.toLowerCase();
    const contactId = email ? emailToContactId[email] : null;
    try {
      const id = await createSalesOrder(token, o, contactId);
      console.log(`salesorder: ${o.name} -> ${id}`);
    } catch (err) {
      console.log(`salesorder skipped for ${o.name}: ${err.message}`);
    }
  }

  console.log("\nDone. Check Dynamics 365 → Contacts (and Sales Orders).");
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});