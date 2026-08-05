import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";

/**
 * loader() runs on the SERVER.
 * It authenticates the request and queries Shopify's GraphQL Admin API
 * for products, returning image, name, price and inventory quantity.
 */
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(`
    #graphql
    query getProducts {
      shop {
        currencyCode
      }
      products(first: 25, sortKey: TITLE) {
        edges {
          node {
            id
            title
            featuredImage {
              url
              altText
            }
            variants(first: 1) {
              edges {
                node {
                  price
                  inventoryQuantity
                }
              }
            }
          }
        }
      }
    }
  `);

  const json = await response.json();
  const currency = json.data.shop.currencyCode;

  const products = json.data.products.edges.map(({ node }) => {
    const variant = node.variants.edges[0]?.node;
    return {
      id: node.id,
      title: node.title,
      image: node.featuredImage?.url || null,
      imageAlt: node.featuredImage?.altText || node.title,
      price: variant?.price ?? "0.00",
      inventory: variant?.inventoryQuantity ?? 0,
    };
  });

  return { products, currency };
};

/* ---- simple inline styles (no external UI library needed) ---- */
const styles = {
  wrap: {
    maxWidth: 920,
    margin: "0 auto",
    padding: "28px 16px",
    fontFamily:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    color: "#1a1a1a",
  },
  h1: { fontSize: 22, fontWeight: 700, margin: "0 0 4px" },
  sub: { color: "#6b7280", fontSize: 14, margin: "0 0 20px" },
  card: {
    border: "1px solid #e5e7eb",
    borderRadius: 12,
    overflow: "hidden",
    boxShadow: "0 1px 2px rgba(0,0,0,0.04)",
    background: "#fff",
  },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 14 },
  th: {
    textAlign: "left",
    padding: "12px 16px",
    background: "#f9fafb",
    borderBottom: "1px solid #e5e7eb",
    color: "#374151",
    fontWeight: 600,
  },
  td: { padding: "12px 16px", borderBottom: "1px solid #f0f0f0", verticalAlign: "middle" },
  img: { width: 44, height: 44, borderRadius: 8, objectFit: "cover", background: "#f3f4f6" },
  noImg: {
    width: 44,
    height: 44,
    borderRadius: 8,
    background: "#f3f4f6",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "#9ca3af",
    fontSize: 11,
  },
  name: { fontWeight: 600 },
  pill: (inStock) => ({
    display: "inline-block",
    padding: "3px 10px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 600,
    background: inStock ? "#e6f4ea" : "#fdecea",
    color: inStock ? "#137333" : "#c5221f",
  }),
};

export default function ProductListing() {
  const { products, currency } = useLoaderData();

  return (
    <div style={styles.wrap}>
      <h1 style={styles.h1}>Product Listing</h1>
      <p style={styles.sub}>
        {products.length} products · fetched live from Shopify GraphQL Admin API
      </p>

      <div style={styles.card}>
        <table style={styles.table}>
          <thead>
            <tr>
              <th style={styles.th}>Image</th>
              <th style={styles.th}>Product Name</th>
              <th style={styles.th}>Price</th>
              <th style={styles.th}>Inventory</th>
            </tr>
          </thead>
          <tbody>
            {products.length === 0 ? (
              <tr>
                <td style={styles.td} colSpan={4}>
                  No products found. Add some products in your store admin.
                </td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p.id}>
                  <td style={styles.td}>
                    {p.image ? (
                      <img src={p.image} alt={p.imageAlt} style={styles.img} />
                    ) : (
                      <div style={styles.noImg}>No img</div>
                    )}
                  </td>
                  <td style={styles.td}>
                    <span style={styles.name}>{p.title}</span>
                  </td>
                  <td style={styles.td}>
                    {currency} {p.price}
                  </td>
                  <td style={styles.td}>
                    <span style={styles.pill(p.inventory > 0)}>
                      {p.inventory} in stock
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
