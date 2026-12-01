/** Linear scan of bounded source HTML. No DOM execution or backtracking over malformed markup. */
export function scanResearchHtml(html:string){
 const metadata:Record<string,string>=Object.create(null),all:string[]=[],article:string[]=[],main:string[]=[],titles:string[]=[],links:string[]=[];
 const images:Array<{url:string;alt:string;priority:number;width:number;height:number}>=[],containers:Array<{tag:string;content:boolean;excluded:boolean}>=[];
 const ignored:Record<string,number>=Object.create(null);let ignoredDepth=0,articleDepth=0,mainDepth=0,titleDepth=0;
 const blocked=new Set(['nav','header','footer','aside','form','svg','noscript']);
 let cursor=0;
 while(cursor<html.length){
  const start=html.indexOf('<',cursor),endText=start<0?html.length:start;
  if(endText>cursor&&!ignoredDepth){const text=html.slice(cursor,endText);if(titleDepth)titles.push(text);else{all.push(text);if(articleDepth)article.push(text);if(mainDepth)main.push(text);}}
  if(start<0)break;
  if(html.startsWith('<!--',start)){const end=html.indexOf('-->',start+4);if(end<0)break;cursor=end+3;continue;}
  let end=start+1,quote='';
  for(;end<html.length;end++){const ch=html[end];if(quote){if(ch===quote)quote='';}else if(ch==='"'||ch==="'")quote=ch;else if(ch==='>')break;}
  if(end===html.length)break;
  const tag=html.slice(start+1,Math.min(end,start+4097)),match=/^\s*(\/?)\s*([a-z][a-z0-9:-]*)/i.exec(tag);
  cursor=end+1;if(!match)continue;
  const closing=!!match[1],name=match[2].toLowerCase();
  // Script/style are raw text in HTML. A comparison such as `year < 2016`
  // must not consume their closing tag or hide all subsequent article content.
  if(name==='script'||name==='style'){
   if(!closing){const close=new RegExp(`</${name}\\s*>`,'gi');close.lastIndex=cursor;if(!close.exec(html))break;cursor=close.lastIndex;}
   continue;
  }
  if(blocked.has(name)){const count=ignored[name]??0;if(closing&&count){ignored[name]=count-1;ignoredDepth--;}else if(!closing&&!/\/\s*$/.test(tag)){ignored[name]=count+1;ignoredDepth++;}continue;}
  if(ignoredDepth)continue;
  if(name==='article')articleDepth=Math.max(0,articleDepth+(closing?-1:1));
  if(name==='main')mainDepth=Math.max(0,mainDepth+(closing?-1:1));
  if(name==='title')titleDepth=Math.max(0,titleDepth+(closing?-1:1));
  if(name==='p'||name==='br'||name==='div'||/^h[1-6]$/.test(name)){all.push(' ');if(articleDepth)article.push(' ');if(mainDepth)main.push(' ');}
  if(closing&&(name==='div'||name==='section')){if(containers.at(-1)?.tag===name)containers.pop();continue;}
  if(closing||!['meta','a','div','section','img','source'].includes(name)||end-start>4096)continue;
  const attrs:Record<string,string>=Object.create(null);let at=match[0].length,count=0;
  while(at<tag.length&&count<40){
   while(at<tag.length&&!/[\w:-]/.test(tag[at]))at++;
   const begin=at;while(at<tag.length&&/[\w:-]/.test(tag[at]))at++;
   const key=tag.slice(begin,at).toLowerCase();while(at<tag.length&&/\s/.test(tag[at]))at++;
   if(tag[at]!=='=')continue;at++;while(at<tag.length&&/\s/.test(tag[at]))at++;
   let value='';if(tag[at]==='"'||tag[at]==="'"){const delimiter=tag[at++],last=tag.indexOf(delimiter,at);if(last<0)break;value=tag.slice(at,last);at=last+1;}
   else{const first=at;while(at<tag.length&&!/\s/.test(tag[at]))at++;value=tag.slice(first,at);}
   attrs[key]=value;count++;
  }
  if(name==='meta'&&attrs.content)metadata[attrs.property??attrs.name??'']=attrs.content;
  if(name==='a'&&attrs.href&&links.length<1000)links.push(attrs.href);
  if(name==='div'||name==='section'){
   const label=(attrs.id??'')+' '+(attrs.class??''),parent=containers.at(-1);
   containers.push({tag:name,content:Boolean(parent?.content)||/(?:article[-_]?content|article[-_]?body|news[-_]?info|news[-_]?content|rich_media_content|post[-_]?content|story[-_]?body)/i.test(label),excluded:Boolean(parent?.excluded)||/(?:recommend|related|advert|banner|sidebar|(?:^|[\s_-])ads?(?:$|[\s_-]))/i.test(label)});
  }
  if((name==='img'||name==='source')&&images.length<80){
   if(containers.at(-1)?.excluded)continue;
   const priority=articleDepth>0?3:containers.at(-1)?.content?2:mainDepth>0?1:0;
   const srcset=attrs['data-srcset']??attrs.srcset;
   const responsive=srcset?.split(',').map(value=>value.trim().split(/\s+/)).sort((a,b)=>(parseFloat(b[1])||0)-(parseFloat(a[1])||0))[0]?.[0];
   const url=attrs['data-original']??attrs['data-src']??attrs['data-lazy-src']??responsive??attrs.src;
   if(url)images.push({url,alt:attrs.alt??'',priority,width:Number(attrs.width??attrs.w)||0,height:Number(attrs.height??attrs.h)||0});
  }
 }
 return {metadata,title:titles.join(' '),text:(article.length?article:main.length?main:all).join(' '),links,images};
}
