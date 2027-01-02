"use strict";
const {test}=require("node:test"); const assert=require("node:assert/strict");
const {inferCategory,assignCategoryIfMissing}=require("../lib/productCategory");
const cases=[
  ["Ready To Wear 2pc Suit Thread And Motifs","Kameez and trousers","salwar"],
  ["Maria B 3 Piece Unstitched Lawn Suit","Shirt trousers dupatta","unstitched"],
  ["Unstitched Fabric","Raw silk","fabric"],
  ["Cashmere Shawl","Wear with a dress","scarves"],
  ["Black Peshawari Sandals","","sandals"],
  ["Blue Straight Trousers","","bottoms"],
  ["Embroidered Maxi Dress","","dresses"],
  ["Silk Kurta","","kurta"],
  ["Pink Lehenga","","sari"],
  ["Ethnic Co-ord Set","","outfits"],
  ["Leather Handbag","","handbags"],
  ["Gold Earrings","","earrings"],
  ["Men Sweatshirt","","sweatshirt"],
  ["Wool Sweater","","sweater"],
  ["Black Hoodie","","hoodie"],
  ["Kurta and Trouser","","outfits"],
  ["Oudh Perfume","","fragrance"],
  ["SKU X123","","dresses"]
];
for(const [title,descriptionHtml,key] of cases)test(title,()=>assert.equal(inferCategory({title,descriptionHtml}).key,key));
test("unknown marks approved fallback",()=>assert.equal(inferCategory({title:"SKU X123"}).fallback,true));
test("existing category preserved",()=>assert.equal(inferCategory({title:"Suit",category:{id:"gid://shopify/TaxonomyCategory/aa-1-4"}}).key,null));
test("live assignment resolves exact official name and reads back",async()=>{
 const id="gid://shopify/Product/1",category={id:"gid://shopify/TaxonomyCategory/test-fixture",name:"Salwar Kameez & Suit Sets",fullName:"Apparel & Accessories > Clothing > Traditional & Ceremonial Clothing > Salwar Kameez & Suit Sets"};
 let saved=null,writes=0;
 const fake={graphql:async(q)=>q.includes("CategorySearch")?{taxonomy:{categories:{edges:[{node:category}]}}}:{product:{id,category:saved}},updateProduct:async(pid,values)=>{assert.equal(pid,id);assert.deepEqual(values,{categoryId:category.id});saved=category;writes++;}};
 const result=await assignCategoryIfMissing(fake,{id,title:"2pc suit",descriptionHtml:"Kameez and trousers"});
 assert.equal(result.status,"assigned"); assert.equal(writes,1);
});
test("concurrent merchant category is preserved",async()=>{
 const id="gid://shopify/Product/1",existing={id:"gid://shopify/TaxonomyCategory/existing",name:"Coats & Jackets",fullName:"Apparel & Accessories > Clothing > Outerwear > Coats & Jackets"};
 const cat={id:"gid://shopify/TaxonomyCategory/fixture",name:"Dresses",fullName:"Apparel & Accessories > Clothing > Dresses"};
 const fake={graphql:async(q)=>q.includes("CategorySearch")?{taxonomy:{categories:{edges:[{node:cat}]}}}:{product:{id,category:existing}},updateProduct:()=>assert.fail("must preserve")};
 assert.equal((await assignCategoryIfMissing(fake,{id,title:"Dress"})).status,"preserved");
});


