// Event-target and clock harness for component checks of the real browser host.
export function browserHarness() {
  const original = Object.fromEntries(["window","document","requestAnimationFrame","cancelAnimationFrame"].map(key => [key,globalThis[key]]));
  const target = (extra={}) => {
    const listeners=new Map();
    return { ...extra, listeners,
      addEventListener(type,fn) { if(!listeners.has(type)) listeners.set(type,new Set()); listeners.get(type).add(fn); },
      removeEventListener(type,fn) { listeners.get(type)?.delete(fn); },
      dispatch(type,event={}) {
        const dispatched={defaultPrevented:false,preventDefault(){this.defaultPrevented=true;},...event};
        for(const fn of [...(listeners.get(type)??[])]) fn(dispatched);
        return dispatched;
      },
    };
  };
  const elements=new Map();
  let focusedElement=null;
  let hasFocus=true;
  const makeElement=(tagName="div")=>{
    const children=[];
    const captures=new Set();
    const node=target({tagName:tagName.toUpperCase(),textContent:"",hidden:false,open:false,disabled:false,
      className:"",type:"",dataset:{},attributes:{},style:{setProperty(){}},children,
      rect:{left:0,top:0,width:112,height:112},captureFailure:false,capturedPointers:captures,
      setAttribute(key,value){this.attributes[key]=value;},
      getAttribute(key){return this.attributes[key]??null;},
      append(child){children.push(child);},
      replaceChildren(...next){children.splice(0,children.length,...next);},
      focus(){focusedElement=this;},
      showModal(){this.open=true;},
      close(){if(!this.open)return;this.open=false;this.dispatch("close",{});},
      getBoundingClientRect(){return {...this.rect};},
      setPointerCapture(id){if(this.captureFailure)throw new Error("pointer capture unavailable");captures.add(id);},
      hasPointerCapture:id=>captures.has(id),
      releasePointerCapture:id=>captures.delete(id),
    });
    node.ownerDocument=document;
    const dispatch=node.dispatch.bind(node);
    node.dispatch=(type,event={})=>{
      const bubbled={...event,target:event.target??node,bubbles:event.bubbles??true};
      const result=dispatch(type,bubbled);
      if(bubbled.bubbles) document.dispatch(type,{...bubbled,currentTarget:document});
      return result;
    };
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
  const document=target({visibilityState:"visible",hasFocus:()=>hasFocus,getElementById:element,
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
    pointer(id,type,pointerId,x=56,y=56) {return element(id).dispatch(type,{pointerId,clientX:x,clientY:y});},
    pointerDocument(type,pointerId,x=56,y=56) {return document.dispatch(type,{pointerId,clientX:x,clientY:y});},
    visibility(state) {document.visibilityState=state;document.dispatch("visibilitychange",{});},
    focus(value) {hasFocus=value;window.dispatch(value?"focus":"blur",{});},
    restore(){for(const [key,value] of Object.entries(original)) if(value===undefined)delete globalThis[key];else globalThis[key]=value;},
  };
}
