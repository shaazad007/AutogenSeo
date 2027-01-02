"use strict";
// Shopify standard taxonomy categories, resolved against this store's API.
// Never overwrite a category already assigned by the merchant.
// No extra AI calls: use source title, description, product type and verified output.
const SPEC={
  salwar:{names:["Salwar Kameez & Suit Sets","Traditional & Ceremonial Clothing"],scope:"Traditional & Ceremonial Clothing"},
  kurta:{names:["Kurtas & Kurta Sets","Traditional & Ceremonial Clothing"],scope:"Traditional & Ceremonial Clothing"},
  unstitched:{names:["Unstitched Suit Sets","Fabric","Fabrics"],scope:null},
  fabric:{names:["Fabric","Fabrics"],scope:"Craft"},
  sari:{names:["Saris & Lehengas"],scope:"Traditional & Ceremonial Clothing"},
  abaya:{names:["Abayas & Jilbabs"],scope:"Traditional & Ceremonial Clothing"},
  kaftan:{names:["Kaftans"],scope:"Traditional & Ceremonial Clothing"},
  outfits:{names:["Outfit Sets"],scope:"> Clothing >"},
  suit:{names:["Suits"],scope:"> Clothing >"},
  scarves:{names:["Scarves & Shawls","Scarves","Shawls"],scope:"Clothing Accessories"},
  headwear:{names:["Headscarves","Scarves & Shawls","Scarves"],scope:"Clothing Accessories"},
  dresses:{names:["Dresses"],scope:"> Clothing >"},
  bottoms:{names:["Trousers","Pants"],scope:"> Clothing > Pants"},
  leggings:{names:["Leggings","Pants"],scope:"> Clothing > Pants"},
  jeans:{names:["Jeans","Pants"],scope:"> Clothing > Pants"},
  shorts:{names:["Shorts"],scope:"> Clothing > Shorts"},
  skirts:{names:["Skirts"],scope:"> Clothing > Skirts"},
  tops:{names:["Shirts","Clothing Tops"],scope:"Clothing Tops"},
  tees:{names:["T-Shirts","Clothing Tops"],scope:"Clothing Tops"},
  sweater:{names:["Sweaters","Clothing Tops"],scope:"Clothing Tops"},
  hoodie:{names:["Hoodies","Clothing Tops"],scope:"Clothing Tops"},
  sweatshirt:{names:["Sweatshirts","Clothing Tops"],scope:"Clothing Tops"},
  outerwear:{names:["Coats & Jackets"],scope:"> Clothing >"},
  shoes:{names:["Shoes"],scope:"Apparel & Accessories"},
  sandals:{names:["Sandals"],scope:"> Shoes >"},
  boots:{names:["Boots"],scope:"> Shoes >"},
  sneakers:{names:["Sneakers"],scope:"> Shoes >"},
  handbags:{names:["Handbags"],scope:"Apparel & Accessories"},
  wallets:{names:["Wallets"],scope:"Apparel & Accessories"},
  belts:{names:["Belts"],scope:"Clothing Accessories"},
  earrings:{names:["Earrings"],scope:"Jewelry"},
  necklaces:{names:["Necklaces"],scope:"Jewelry"},
  bracelets:{names:["Bracelets"],scope:"Jewelry"},
  rings:{names:["Rings"],scope:"Jewelry"},
  jewelry:{names:["Jewelry"],scope:"Apparel & Accessories"},
  fragrance:{names:["Perfumes & Colognes"],scope:"Health & Beauty"},
  bedding:{names:["Bed Sheets","Bedding"],scope:"Home & Garden"}
};
const clean=x=>String(x||"").replace(/<[^>]+>/g," ").replace(/&nbsp;|&amp;/gi," ").toLowerCase().replace(/[–—_-]/g," ").replace(/\s+/g," ").trim();
const ethnic=/\b(?:shalwar|salwar|shilwar|kameez|qameez|anarkali|sharara|gharara|farshi)\b/;
const set=/\b(?:[234]\s*(?:pc|pcs|piece|pieces)|two piece|three piece|four piece|co\s?ord|matching set|outfit set|suit sets?)\b/;
const bottom=/\b(?:trousers?|pants?|shalwar|salwar|palazzo)\b/;
const top=/\b(?:shirt|kurta|kurti|kameez|qameez|top)\b/;
function categoryIsMissing(category){
  return !category || !category.id || /\/(?:uncategorized|unknown)$/i.test(String(category.id)) || /^uncategorized$/i.test(String(category.name||""));
}
function specific(s){
  if(/\b(?:unstitched|un stitched)\b/.test(s)) return /\b(?:suit|set|[234]\s*(?:pc|piece))\b/.test(s)?"unstitched":"fabric";
  if(/\b(?:sari|saree|lehenga|lengha)\b/.test(s))return "sari";
  if(/\b(?:abaya|jilbab)\b/.test(s))return "abaya";
  if(/\bkaftan\b/.test(s))return "kaftan";
  if(/\b(?:co\s?ord|matching set|outfit set)\b/.test(s))return "outfits";
  if(ethnic.test(s)&&(set.test(s)||bottom.test(s)||/\b(?:shalwar|salwar)\s+(?:kameez|qameez)\b/.test(s)))return "salwar";
  if(/\b(?:suit|[234]\s*(?:pc|piece))\b/.test(s))return null;
  if(/\b(?:kurta|kurti)\b/.test(s))return "kurta";
  if(/\b(?:hijab|headscarf|head scarf)\b/.test(s))return "headwear";
  if(/\b(?:shawl|scarf|scarves|dupatta|stole)\b/.test(s))return "scarves";
  if(/\b(?:handbag|hand bag|clutch|purse|tote bag|crossbody bag)\b/.test(s))return "handbags";
  if(/\bwallet\b/.test(s))return "wallets";
  if(/\b(?:sandal|sandals|khussa|khussas|chappal|slippers)\b/.test(s))return "sandals";
  if(/\b(?:sneakers|trainers)\b/.test(s))return "sneakers";
  if(/\bboots?\b/.test(s))return "boots";
  if(/\b(?:shoes?|footwear|heels|pumps|loafers|flats)\b/.test(s))return "shoes";
  if(/\b(?:earrings?|jhumk[ai])\b/.test(s))return "earrings";
  if(/\bnecklace(s)?\b/.test(s))return "necklaces";
  if(/\b(?:bracelets?|bangles?)\b/.test(s))return "bracelets";
  if(/\brings?\b/.test(s))return "rings";
  if(/\b(?:jewelry|jewellery)\b/.test(s))return "jewelry";
  if(/\b(?:perfume|eau de parfum|cologne|fragrance|attar)\b/.test(s))return "fragrance";
  if(/\b(?:bedsheets?|bed sheets?|bedding)\b/.test(s))return "bedding";
  if(/\bbelts?\b/.test(s))return "belts";
  if(/\b(?:fabric|cloth)\s+(?:by the|per)\s+(?:metre|meter|yard)\b/.test(s)||/\b(?:unstitched fabric|fabric only)\b/.test(s))return "fabric";
  if(/\b(?:jeans|denim jeans)\b/.test(s))return "jeans";
  if(/\bleggings?\b/.test(s))return "leggings";
  if(/\bshorts\b/.test(s))return "shorts";
  if(/\bskirts?\b/.test(s))return "skirts";
  if(/\b(?:trouser|trousers|pants|palazzo)\b/.test(s))return "bottoms";
  if(/\b(?:hoodie|hoodies)\b/.test(s))return "hoodie";
  if(/\b(?:sweatshirt|sweatshirts)\b/.test(s))return "sweatshirt";
  if(/\b(?:sweater|sweaters|cardigan)\b/.test(s))return "sweater";
  if(/\b(?:coat|coats|jacket|jackets|blazer)\b/.test(s))return "outerwear";
  if(/\b(?:t shirt|tee shirt|tshirt|tees)\b/.test(s))return "tees";
  if(/\b(?:dress|dresses|gown|maxi|frock)\b/.test(s))return "dresses";
  if(/\b(?:shirt|shirts|blouse|blouses|tunic|top)\b/.test(s))return "tops";
  return null;
}
function inferCategory(product, result={}){
  if(!categoryIsMissing(product.category)) return {key:null,reason:"existing"};
  const title=clean(product.title), type=clean(product.productType);
  const detail=clean(product.originalDescriptionHtml||product.descriptionHtml);
  const ai=clean(result.product_metafields?.outfit_type);
  const t=title+" "+type;
  // Standalone title/type evidence is more reliable than component words in long description.
  if(top.test(t)&&bottom.test(t)&&/\b(?:and|with|set)\b|&/.test(t))return {key:ethnic.test(t)?"salwar":"outfits",reason:"explicit garment combination"};
  const direct=specific(t);
  if(direct) return {key:direct,reason:"title/type"};
  if(/\b(?:unstitched|un stitched)\b/.test(detail)&&(set.test(t)||/\bsuit\b/.test(t))) return {key:"unstitched",reason:"source detail"};
  if((set.test(t)||/\bsuit\b/.test(t))&&(ethnic.test(t+" "+detail+" "+ai)||(top.test(detail)&&bottom.test(detail))))return {key:"salwar",reason:"set and components"};
  if(set.test(t))return {key:"outfits",reason:"explicit outfit set"};
  if(/\b(?:business suit|tuxedo|blazer suit)\b/.test(t))return {key:"suit",reason:"formal suit"};
  const aiKey=specific(ai);
  if(aiKey) return {key:aiKey,reason:"product analysis"};
  // Avoid picking a component of a multi-piece set from description alone.
  if(ethnic.test(detail)&&top.test(detail)&&bottom.test(detail))return {key:"salwar",reason:"source set components"};
  if(set.test(detail)&&top.test(detail)&&bottom.test(detail))return {key:"outfits",reason:"source set components"};
  const first=detail.slice(0,220);
  const detailKey=specific(first);
  if(detailKey)return {key:detailKey,reason:"source detail"};
  return {key:"dresses",reason:"owner-approved unmatched Dresses fallback",fallback:true};
}
const cache=new WeakMap();
async function resolveCategory(shopify,key){
  if(!SPEC[key])return null;
  let byKey=cache.get(shopify);if(!byKey){byKey=new Map();cache.set(shopify,byKey);}
  if(byKey.has(key))return byKey.get(key);
  const spec=SPEC[key];
  for(const name of spec.names){
    const data=await shopify.graphql("query CategorySearch($search:String!){taxonomy{categories(search:$search,first:100){edges{node{id name fullName}}}}}",{search:name});
    const choices=(data.taxonomy?.categories?.edges||[]).map(e=>e.node).filter(n=>n&&n.name.toLowerCase()===name.toLowerCase()&&(!spec.scope||n.fullName.toLowerCase().includes(spec.scope.toLowerCase()))&&String(n.id).startsWith("gid://shopify/TaxonomyCategory/"));
    // Avoid arbitrary selection among multiple exact names.
    if(choices.length===1){byKey.set(key,choices[0]);return choices[0];}
  }
  byKey.set(key,null);return null;
}
async function readCategoryProduct(shopify,id){
  return (await shopify.graphql("query CategoryProduct($id:ID!){product(id:$id){id title status handle category{id name fullName}}}",{id})).product;
}
async function assignCategoryIfMissing(shopify,product,result={}){
  const inferred=inferCategory(product,result);
  if(!inferred.key)return {status:"preserved",category:product.category};
  let cat=await resolveCategory(shopify,inferred.key);
  let reason=inferred.reason;
  if(!cat&&inferred.key!=="dresses"){cat=await resolveCategory(shopify,"dresses");reason="owner-approved unmatched Dresses fallback (taxonomy lookup had no exact match)";}
  if(!cat)return {status:"unresolved",reason:"No verified Shopify taxonomy match"};
  const latest=await readCategoryProduct(shopify,product.id);
  if(!latest||latest.id!==product.id)throw new Error("Product identity changed before category update.");
  if(!categoryIsMissing(latest.category))return {status:"preserved",category:latest.category};
  await shopify.updateProduct(product.id,{categoryId:cat.id});
  const after=await readCategoryProduct(shopify,product.id);
  if(after?.id!==product.id||after.category?.id!==cat.id)throw new Error("Category write readback did not match.");
  return {status:"assigned",category:after.category,reason};
}
module.exports={inferCategory,resolveCategory,categoryIsMissing,assignCategoryIfMissing};


