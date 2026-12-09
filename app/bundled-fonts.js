// APK resources are registered by URL. Chromium requests font bytes when a document uses that face.
"use strict";
(() => {
  const faceFiles = new Map(), failed = new Set(), families = new Map(), choices = [], faces = [];
  const groups = ["KoPub", "KoPubWorld"];
  const styles = [["바탕", "Batang"], ["돋움", "Dotum"]];
  const weights = [["Light", "라이트", "100 449"], ["Medium", "미디움", "450 549"], ["Bold", "볼드", "550 1000"]];
  const key = name => String(name).trim().replace(/^["']|["']$/g,"").toLowerCase();
  function register(names, filename, weight, format) {
    const url = new URL("bundled-fonts/" + encodeURIComponent(filename), document.baseURI).href;
    for (const family of new Set(names)) {
      const id = key(family), files = families.get(id) || new Set();
      if (files.has(filename)) continue;
      const face = new FontFace(family, 'url("' + url + '") format("' + format + '")', {weight,display:"swap"});
      document.fonts.add(face);
      faceFiles.set(face,filename);
      files.add(filename); families.set(id,files);
    }
  }
  for (const group of groups) for (const [ko,en] of styles) {
    const bases = [group+ko+"체",group+en,group+" "+en,group+" "+ko,group+" "+ko+"체",group+ko];
    for (const [weight,translated,range] of weights) {
      const file = group+" "+en+" "+weight+".ttf";
      register(bases,file,range,"truetype");
      const names = bases.flatMap(name => [name+" "+weight,name+weight]);
      names.push(group+ko+"체 "+translated,group+ko+"체"+translated,group+en+"-"+weight);
      // A named cut (e.g. KoPub돋움체 Bold) remains that file at every CSS weight.
      register(names,file,"1 1000","truetype");
      const family = group+ko+"체 "+weight;
      choices.push(family);
      faces.push({family, weight:({Light:300, Medium:500, Bold:700})[weight]});
    }
  }
  register(["Pretendard","Pretendard Variable","PretendardVariable","프리텐다드","프리텐다드 Variable"],"PretendardVariable.woff2","100 900","woff2");
  choices.push("Pretendard");
  faces.push({family:"Pretendard", aliases:["Pretendard Variable", "PretendardVariable", "프리텐다드", "프리텐다드 Variable"], weight:"100 900"});
  document.fonts.addEventListener("loadingerror", event => {
    for (const face of event.fontfaces || []) if (faceFiles.has(face)) failed.add(faceFiles.get(face));
  });
  function has(name) {
    const files = families.get(key(name));
    return !!files && [...files].some(file => !failed.has(file));
  }
  const licenses = [
    {label:"KoPub·KoPubWorld 이용 약관",file:"KoPub-license.txt"},
    {label:"Pretendard 라이선스",file:"Pretendard-LICENSE.txt"},
  ];
  async function licenseText(index) {
    const item = licenses[index];
    if (!item) throw Error("글꼴 이용 약관을 찾을 수 없어요.");
    const response = await fetch(new URL("bundled-fonts/"+item.file,document.baseURI));
    if (!response.ok) throw Error("글꼴 이용 약관을 읽지 못했어요. 다시 열어 주세요.");
    return response.text();
  }
  window.MGBundledFonts = {choices, faces, has, licenses, licenseText};
  window.MGFonts?.setSystemFaces(faces);
})();
