// GENERATED FROM schemas/gbesebook.schema.md — do not edit by hand.

export const schema = {
  "app": "gbesebook",
  "title": "GbeseBook",
  "version": 1,
  "entities": [
    {
      "name": "Customer",
      "title": "Customer",
      "fields": [
        {
          "name": "firstName",
          "type": "text",
          "required": true
        },
        {
          "name": "lastName",
          "type": "text"
        },
        {
          "name": "phone",
          "type": "phone",
          "required": true
        },
        {
          "name": "email",
          "type": "email"
        },
        {
          "name": "notes",
          "type": "text",
          "showOptional": true
        },
        {
          "name": "picture",
          "type": "text",
          "system": true
        }
      ],
      "computed": [
        {
          "name": "balance",
          "from": "Entry",
          "rule": "sum of Entry.amount where Entry.customer = this and Entry.kind = credit, minus sum of Entry.amount where Entry.customer = this and Entry.kind = payment"
        },
        {
          "name": "lastActivity",
          "from": "Entry",
          "rule": "latest Entry.date where Entry.customer = this; empty if the customer has no entries"
        }
      ]
    },
    {
      "name": "Entry",
      "title": "Entry",
      "fields": [
        {
          "name": "customer",
          "type": "ref",
          "target": "Customer",
          "required": true
        },
        {
          "name": "kind",
          "type": "enum",
          "values": [
            "credit",
            "payment"
          ],
          "required": true
        },
        {
          "name": "item",
          "type": "text"
        },
        {
          "name": "quantity",
          "type": "number"
        },
        {
          "name": "unitPrice",
          "type": "money"
        },
        {
          "name": "amount",
          "type": "money",
          "required": true,
          "min": 1
        },
        {
          "name": "date",
          "type": "date",
          "required": true,
          "default": "today"
        },
        {
          "name": "orderId",
          "type": "text",
          "system": true
        },
        {
          "name": "orderNo",
          "type": "number",
          "system": true
        }
      ],
      "validation": [
        "item is required when kind = credit (a payment needs no item)",
        "amount must be greater than 0"
      ]
    }
  ],
  "relations": [
    {
      "from": "Entry.customer",
      "to": "Customer"
    }
  ],
  "reports": [
    {
      "name": "dailySummary",
      "title": "Daily summary",
      "source": "Entry",
      "filter": "date = today",
      "totals": "total credit given today; total payments received today; number of entries today"
    },
    {
      "name": "defaulterList",
      "title": "Who owes me",
      "source": "Customer",
      "filter": "balance > 0",
      "order": "oldest unpaid entry first",
      "shows": "customer name, balance, days since their oldest unpaid credit entry"
    },
    {
      "name": "customerStatement",
      "title": "Customer statement",
      "source": "Entry",
      "filter": "customer = selected customer",
      "order": "date, oldest first",
      "totals": "total credit; total paid; balance"
    }
  ],
  "profile": {
    "fields": [
      { "name": "ownerName", "label": "Owner Name" },
      { "name": "shopName", "label": "Shop Name", "display": true },
      { "name": "currency", "label": "Currency", "type": "select", "settings": true },
      { "name": "businessType", "label": "Business Type" },
      { "name": "shopAddress", "label": "Shop Address" },
      { "name": "businessPhone", "label": "Business Phone", "type": "tel" }
    ],
    "secondLine": ["businessType"]
  }
};
