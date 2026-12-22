import { z } from "zod";

export const items = [
  { id: "mug", name: "Enamel mug", price: 14 },
  { id: "kettle", name: "Camp kettle", price: 38 },
  { id: "lamp", name: "Reading lamp", price: 52 },
  { id: "lantern", name: "Camp lantern", price: 29 },
];

export const findItems = (query: string) =>
  items.filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()));

export const cartInput = z.object({
  id: z.string().describe("An item id from search_items."),
  quantity: z.number().int().min(1).default(1),
});
