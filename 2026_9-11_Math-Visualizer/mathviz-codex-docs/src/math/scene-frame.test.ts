// @vitest-environment node
import { it,expect } from "vitest";
import { SceneCompiler } from "./scene-frame";
import { createLabStore } from "@/stores/lab-store";
it("参数、显隐和非法草稿不重新编译；删除后释放缓存",()=>{
 const store=createLabStore(),id=store.getState().activeId!,compiler=new SceneCompiler();
 store.getState().draft(id,"a x");store.getState().commit(id,"a x");
 const first=compiler.build(store.getState()).functions.get(id)!;
 store.getState().parameter("a",2);
 expect(compiler.build(store.getState()).functions.get(id)).toBe(first);
 store.getState().draft(id,"x+");store.getState().commit(id,"x+");
 expect(compiler.build(store.getState()).functions.get(id)).toBe(first);
 store.getState().toggle(id);expect(compiler.build(store.getState()).scene.objects[0].visible).toBe(false);
 store.getState().remove(id);expect(compiler.build(store.getState()).functions.size).toBe(0);
 compiler.clear();
});

