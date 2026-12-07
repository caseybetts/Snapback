// Event-target and clock harness for component checks of the real browser host.
export function browserHarness() {
  const original = Object.fromEntries(["window","document","requestAnimationFrame","cancelAnimationFrame"].map(key => [key,globalThis[key]]));
  const target = (extra={}) => {
    const listeners=new Map();
    return { ...extra, listeners,
      addEventListener(type,fn) { if(!listeners.has(type)) listeners.set(type,new Set()); listeners.get(type).add(fn); },
      removeEventListener(type,fn) { listeners.get(type)?.delete(fn); },
      dispatch(type,event={}) { for(const fn of [...(listeners.get(type)??[])]) fn({preventDefault(){},...event}); },
    };
  };
  const elements=new Map();
  let focusedElement=null;
  const makeElement=(tagName="div")=>{
    const children=[];
    const node=target({tagName:tagName.toUpperCase(),textContent:"",hidden:false,open:false,disabled:false,
      className:"",type:"",dataset:{},attributes:{},style:{setProperty(){}},children,
      setAttribute(key,value){this.attributes[key]=value;},
      getAttribute(key){return this.attributes[key]??null;},
      append(child){children.push(child);},
      replaceChildren(...next){children.splice(0,children.length,...next);},
      focus(){focusedElement=this;},
      showModal(){this.open=true;},
      close(){if(!this.open)return;this.open=false;this.dispatch("close",{});},
      getBoundingClientRect:()=>({left:0,top:0,width:112,height:112}),
      setPointerCapture:id=>captures.add(id),hasPointerCapture:id=>captures.has(id),
      releasePointerCapture:id=>captures.delete(id),
    });
    const captures=new Set();
    return node;
  };
  const element=id=>{
    if(!elements.has(id)) {
      elements.set(id,makeElement());
    }
    return elements.get(id);
  };
  const calls=[];
  const context=new Proxy({canvas:{width:720,height:480},measureText:text=>({width:text.length*20})},{
    get:(obj,key)=>key in obj?obj[key]:(...args)=>calls.push([key,...args]),
    set:(obj,key,value)=>{obj[key]=value;return true;},
  });
  const document=target({visibilityState:"visible",hasFocus:()=>true,getElementById:element,
    createElement:tag=>makeElement(tag)});
  Object.defineProperty(document,"activeElement",{get:()=>focusedElement});
  const window=target({devicePixelRatio:1});
  const canvas={ownerDocument:document,width:720,height:480,getContext:()=>context,getBoundingClientRect:()=>({width:720,height:480})};
  const hud={ownerDocument:document};
  let now=0,next=0;
  const frames=new Map();
  globalThis.window=window;globalThis.document=document;
  globalThis.requestAnimationFrame=fn=>{frames.set(++next,fn);return next;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  return {window,document,canvas,hud,element,calls,frames,clock:{nowUs:()=>now},
    frame(ms=0) { now+=Math.round(ms*1000); const ready=[...frames.values()];frames.clear();for(const fn of ready) fn(now/1000); },
    key(code,down=true) {window.dispatch(down?"keydown":"keyup",{code,repeat:false,timeStamp:(now+1)/1000,type:down?"keydown":"keyup"});},
    pointer(id,type,pointerId,x=56,y=56) {element(id).dispatch(type,{pointerId,clientX:x,clientY:y});},
    restore(){for(const [key,value] of Object.entries(original)) if(value===undefined)delete globalThis[key];else globalThis[key]=value;},
  };
}
