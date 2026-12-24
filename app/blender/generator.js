const BLENDER_INTENT_RE =
  /\b(?:blender|3d\s*model|mesh|rig(?:ging)?|armature|character|walk\s*cycle|keyframe|shader|material|texture|uv\s*map|subdivision|render(?:ing)?|lighting|viewport|\.blend|\.fbx|\.glb|\.obj|\.stl)\b/i;

function isBlenderIntent(text) {
  return BLENDER_INTENT_RE.test(String(text || ""));
}

const pyStr = (s) => JSON.stringify(String(s ?? ""));

function buildInspectScript() {
  return `
import bpy, json

objs = []
for o in bpy.data.objects:
    entry = {
        "name": o.name,
        "type": o.type,
        "location": [round(v, 4) for v in o.location],
        "dimensions": [round(v, 4) for v in o.dimensions],
        "selected": o.select_get(),
        "modifiers": [m.name for m in o.modifiers],
        "materials": [m.name for m in o.data.materials if m] if hasattr(o.data, "materials") else [],
        "vertices": len(o.data.vertices) if o.type == "MESH" and o.data else 0,
        "uvLayers": len(o.data.uv_layers) if o.type == "MESH" and o.data else 0,
    }
    if o.type == "ARMATURE" and o.data:
        entry["bones"] = [b.name for b in o.data.bones]
        entry["ikConstraints"] = [
            pb.name for pb in o.pose.bones
            if any(c.type == 'IK' for c in pb.constraints)
        ] if o.pose else []
    objs.append(entry)

missing_textures = [img.name for img in bpy.data.images if img.source == 'FILE' and not img.has_data]
scene = bpy.context.scene
payload = {
    "blenderVersion": bpy.app.version_string,
    "objectCount": len(objs),
    "objects": objs,
    "selected": [o["name"] for o in objs if o["selected"]],
    "camera": scene.camera.name if scene.camera else None,
    "frameStart": scene.frame_start,
    "frameEnd": scene.frame_end,
    "fps": scene.render.fps,
    "missingTextures": missing_textures,
}
print("MIDSKY_RESULT:" + json.dumps(payload))
`.trim();
}

function buildProceduralMaterialLines(objVar, matName, opts = {}) {
  const preset = String(opts.preset || "noise").toLowerCase();
  const c = opts.color || [0.5, 0.5, 0.5, 1.0];
  const roughness = Number(
    opts.roughness ??
      (preset === "metal" ? 0.22 : preset === "fabric" ? 0.85 : 0.45),
  );
  const metallic = Number(opts.metallic ?? (preset === "metal" ? 0.92 : 0.0));
  const scale = preset === "fabric" ? 45.0 : preset === "wood" ? 8.0 : 12.0;

  return [
    `_mat = bpy.data.materials.new(name=${pyStr(matName)})`,
    `_mat.use_nodes = True`,
    `_nt = _mat.node_tree`,
    `_bsdf = _nt.nodes.get("Principled BSDF")`,
    `_tex_coord = _nt.nodes.new("ShaderNodeTexCoord")`,
    preset === "wood"
      ? `_tex = _nt.nodes.new("ShaderNodeTexWave")`
      : `_tex = _nt.nodes.new("ShaderNodeTexNoise")`,
    `_tex.inputs["Scale"].default_value = ${scale}`,
    `_bump = _nt.nodes.new("ShaderNodeBump")`,
    `_bump.inputs["Strength"].default_value = ${preset === "metal" ? 0.08 : 0.25}`,
    `_mix = _nt.nodes.new("ShaderNodeMix")`,
    `_mix.data_type = 'RGBA'`,
    `_mix.inputs["Factor"].default_value = 0.25`,
    `_mix.inputs[6].default_value = (${c[0]}, ${c[1]}, ${c[2]}, ${c[3] ?? 1.0})`,
    `_mix.inputs[7].default_value = (${Math.max(0, c[0] * 0.55)}, ${Math.max(0, c[1] * 0.55)}, ${Math.max(0, c[2] * 0.55)}, 1.0)`,
    `_nt.links.new(_tex_coord.outputs["Object"], _tex.inputs["Vector"])`,
    `_nt.links.new(_tex.outputs["Fac"], _mix.inputs["Factor"])`,
    `_nt.links.new(_tex.outputs["Fac"], _bump.inputs["Height"])`,
    `if _bsdf:`,
    `    _bsdf.inputs["Roughness"].default_value = ${roughness}`,
    `    _bsdf.inputs["Metallic"].default_value = ${metallic}`,
    `    _nt.links.new(_mix.outputs[2], _bsdf.inputs["Base Color"])`,
    `    _nt.links.new(_bump.outputs["Normal"], _bsdf.inputs["Normal"])`,
    `if hasattr(${objVar}.data, "materials"): ${objVar}.data.materials.append(_mat)`,
  ];
}

function buildSmartUvLines(objVar) {
  return [
    `bpy.context.view_layer.objects.active = ${objVar}`,
    `${objVar}.select_set(True)`,
    `bpy.ops.object.mode_set(mode='EDIT')`,
    `bpy.ops.mesh.select_all(action='SELECT')`,
    `bpy.ops.uv.smart_project(angle_limit=1.15192)`,
    `bpy.ops.object.mode_set(mode='OBJECT')`,
  ];
}

function buildHumanoidRigLines(cname, heightScale, ccolor, materialPreset) {
  const s = heightScale;
  return [
    `# Multi-bone humanoid skeleton with IK legs`,
    `bpy.ops.object.armature_add(enter_editmode=True, location=(0, 0, 0))`,
    `_rig = bpy.context.active_object`,
    `_rig.name = ${cname} + "_Rig"`,
    `_eb = _rig.data.edit_bones`,
    `for _b in list(_eb): _eb.remove(_b)`,
    `def _add_bone(name, head, tail, parent=None, connected=False):`,
    `    b = _eb.new(name)`,
    `    b.head = head`,
    `    b.tail = tail`,
    `    if parent: b.parent = parent`,
    `    b.use_connect = connected`,
    `    return b`,
    `_pelvis = _add_bone("pelvis", (0, 0, ${0.9 * s}), (0, 0, ${1.05 * s}))`,
    `_spine = _add_bone("spine", (0, 0, ${1.05 * s}), (0, 0, ${1.3 * s}), _pelvis, True)`,
    `_chest = _add_bone("chest", (0, 0, ${1.3 * s}), (0, 0, ${1.55 * s}), _spine, True)`,
    `_head_b = _add_bone("head", (0, 0, ${1.55 * s}), (0, 0, ${1.82 * s}), _chest, True)`,
    `for _side, _sx in [("L", 1), ("R", -1)]:`,
    `    _ua = _add_bone("upper_arm_" + _side, (${0.22 * s} * _sx, 0, ${1.5 * s}), (${0.46 * s} * _sx, 0, ${1.3 * s}), _chest, False)`,
    `    _fa = _add_bone("forearm_" + _side, (${0.46 * s} * _sx, 0, ${1.3 * s}), (${0.65 * s} * _sx, 0, ${1.08 * s}), _ua, True)`,
    `    _add_bone("hand_" + _side, (${0.65 * s} * _sx, 0, ${1.08 * s}), (${0.74 * s} * _sx, 0, ${1.0 * s}), _fa, True)`,
    `    _th = _add_bone("thigh_" + _side, (${0.12 * s} * _sx, 0, ${0.9 * s}), (${0.12 * s} * _sx, 0, ${0.48 * s}), _pelvis, False)`,
    `    _sh = _add_bone("shin_" + _side, (${0.12 * s} * _sx, 0, ${0.48 * s}), (${0.12 * s} * _sx, 0, ${0.08 * s}), _th, True)`,
    `    _add_bone("foot_" + _side, (${0.12 * s} * _sx, 0, ${0.08 * s}), (${0.12 * s} * _sx, ${-0.16 * s}, ${0.02 * s}), _sh, True)`,
    `    _add_bone("ik_foot_" + _side, (${0.12 * s} * _sx, 0, ${0.08 * s}), (${0.12 * s} * _sx, ${-0.18 * s}, ${0.08 * s}), None, False)`,
    `bpy.ops.object.mode_set(mode='POSE')`,
    `for _side in ("L", "R"):`,
    `    _pb = _rig.pose.bones["shin_" + _side]`,
    `    _ik = _pb.constraints.new('IK')`,
    `    _ik.target = _rig`,
    `    _ik.subtarget = "ik_foot_" + _side`,
    `    _ik.chain_count = 2`,
    `bpy.ops.object.mode_set(mode='OBJECT')`,
    `# Body parts attached to corresponding bones`,
    `def _attach_part(part_name, kind, loc, scale, bone_name, mat=None):`,
    `    if kind == "sphere": bpy.ops.mesh.primitive_uv_sphere_add(radius=1.0, location=loc)`,
    `    else: bpy.ops.mesh.primitive_cube_add(location=loc)`,
    `    _p = bpy.context.active_object`,
    `    _p.name = part_name`,
    `    _p.scale = scale`,
    `    if mat: _p.data.materials.append(mat)`,
    `    _p.parent = _rig`,
    `    _p.parent_type = 'BONE'`,
    `    _p.parent_bone = bone_name`,
    `    return _p`,
    ...buildProceduralMaterialLines("_rig", "__tmp_cmat", {
      preset: materialPreset || "fabric",
      color: ccolor,
    }).slice(0, -1),
    `_cmat = _mat`,
    `_torso = _attach_part(${cname} + "_Torso", "cube", (0, 0, 0), (0.22, 0.14, ${0.26 * s}), "chest", _cmat)`,
    `_head = _attach_part(${cname} + "_Head", "sphere", (0, 0, 0), (0.14, 0.14, 0.16), "head", None)`,
    `_attach_part(${cname} + "_Arm_L", "cube", (0, 0, 0), (0.06, 0.06, 0.18), "upper_arm_L", _cmat)`,
    `_attach_part(${cname} + "_Arm_R", "cube", (0, 0, 0), (0.06, 0.06, 0.18), "upper_arm_R", _cmat)`,
    `_attach_part(${cname} + "_Leg_L", "cube", (0, 0, 0), (0.08, 0.08, 0.22), "thigh_L", _cmat)`,
    `_attach_part(${cname} + "_Leg_R", "cube", (0, 0, 0), (0.08, 0.08, 0.22), "thigh_R", _cmat)`,
  ];
}

function buildPresetAnimationLines(rigNameExpr, preset, start, end) {
  const p = String(preset || "walk").toLowerCase();
  const mid = Math.round((start + end) / 2);
  if (p === "wave") {
    return [
      `bpy.context.view_layer.objects.active = _anim_obj`,
      `bpy.ops.object.mode_set(mode='POSE')`,
      `_arm = _anim_obj.pose.bones.get("upper_arm_R")`,
      `_fa = _anim_obj.pose.bones.get("forearm_R")`,
      `if _arm and _fa:`,
      `    for _f, _rot in [(${start}, 0.2), (${mid}, 1.4), (${end}, 0.2)]:`,
      `        _arm.rotation_euler[1] = _rot`,
      `        _fa.rotation_euler[0] = -0.8`,
      `        _arm.keyframe_insert(data_path="rotation_euler", frame=_f)`,
      `        _fa.keyframe_insert(data_path="rotation_euler", frame=_f)`,
      `bpy.ops.object.mode_set(mode='OBJECT')`,
    ];
  }
  const stride = p === "run" ? 0.45 : p === "idle" ? 0.02 : 0.25;
  return [
    `bpy.context.view_layer.objects.active = _anim_obj`,
    `bpy.ops.object.mode_set(mode='POSE')`,
    `_ik_l = _anim_obj.pose.bones.get("ik_foot_L")`,
    `_ik_r = _anim_obj.pose.bones.get("ik_foot_R")`,
    `_pelvis = _anim_obj.pose.bones.get("pelvis")`,
    `if _ik_l and _ik_r and _pelvis:`,
    `    for _f, _yl, _yr, _pz in [(${start}, 0.0, 0.0, 0.0), (${mid}, -${stride}, ${stride}, 0.03), (${end}, ${stride}, -${stride}, 0.0)]:`,
    `        _ik_l.location[1] = _yl`,
    `        _ik_r.location[1] = _yr`,
    `        _pelvis.location[2] = _pz`,
    `        _ik_l.keyframe_insert(data_path="location", frame=_f)`,
    `        _ik_r.keyframe_insert(data_path="location", frame=_f)`,
    `        _pelvis.keyframe_insert(data_path="location", frame=_f)`,
    `bpy.ops.object.mode_set(mode='OBJECT')`,
  ];
}

function buildSceneScript({
  clearScene = true,
  objects = [],
  character = null,
  lighting = true,
  camera = true,
  animation = null,
  savePath = null,
  renderPath = null,
} = {}) {
  const lines = ["import bpy, math, json"];
  if (clearScene) {
    lines.push("bpy.ops.wm.read_factory_settings(use_empty=True)");
  }

  for (const obj of objects) {
    const kind = String(obj.kind || "cube").toLowerCase();
    const loc = obj.location || [0, 0, 0];
    const scale = obj.scale || [1, 1, 1];
    if (kind === "table" || kind === "desk") {
      const baseName = obj.name || (kind === "desk" ? "Desk" : "Table");
      const [ox, oy, oz] = loc;
      const [sx, sy, sz] = scale;
      const topZ = oz + 0.75 * sz;
      const legH = 0.72 * sz;
      const matLines = buildProceduralMaterialLines(
        "_part",
        baseName + "_Wood",
        {
          preset: obj.materialPreset || "wood",
          color: obj.color || [0.36, 0.2, 0.1, 1.0],
          roughness: obj.roughness ?? 0.45,
        },
      );
      lines.push(
        `bpy.ops.mesh.primitive_cube_add(size=1.0, location=(${ox}, ${oy}, ${topZ}))`,
        `_part = bpy.context.active_object`,
        `_part.name = ${pyStr(baseName + "_Top")}`,
        `_part.scale = (${1.6 * sx}, ${0.9 * sy}, ${0.08 * sz})`,
        ...matLines,
      );
      const legOffsets = [
        [-0.7 * sx, -0.36 * sy],
        [0.7 * sx, -0.36 * sy],
        [-0.7 * sx, 0.36 * sy],
        [0.7 * sx, 0.36 * sy],
      ];
      legOffsets.forEach(([lx, ly], idx) => {
        lines.push(
          `bpy.ops.mesh.primitive_cube_add(size=1.0, location=(${ox + lx}, ${oy + ly}, ${oz + legH / 2}))`,
          `_part = bpy.context.active_object`,
          `_part.name = ${pyStr(`${baseName}_Leg_${idx + 1}`)}`,
          `_part.scale = (${0.08 * sx}, ${0.08 * sy}, ${legH})`,
          ...matLines,
        );
      });
      continue;
    }
    if (kind === "chair") {
      const baseName = obj.name || "Chair";
      const [ox, oy, oz] = loc;
      const [sx, sy, sz] = scale;
      const matLines = buildProceduralMaterialLines(
        "_part",
        baseName + "_Wood",
        {
          preset: obj.materialPreset || "wood",
          color: obj.color || [0.36, 0.2, 0.1, 1.0],
          roughness: obj.roughness ?? 0.45,
        },
      );
      lines.push(
        `bpy.ops.mesh.primitive_cube_add(size=1.0, location=(${ox}, ${oy}, ${oz + 0.45 * sz}))`,
        `_part = bpy.context.active_object`,
        `_part.name = ${pyStr(baseName + "_Seat")}`,
        `_part.scale = (${0.5 * sx}, ${0.5 * sy}, ${0.06 * sz})`,
        ...matLines,
        `bpy.ops.mesh.primitive_cube_add(size=1.0, location=(${ox}, ${oy + 0.22 * sy}, ${oz + 0.72 * sz}))`,
        `_part = bpy.context.active_object`,
        `_part.name = ${pyStr(baseName + "_Back")}`,
        `_part.scale = (${0.5 * sx}, ${0.06 * sy}, ${0.5 * sz})`,
        ...matLines,
      );
      [
        [-0.2 * sx, -0.2 * sy],
        [0.2 * sx, -0.2 * sy],
        [-0.2 * sx, 0.2 * sy],
        [0.2 * sx, 0.2 * sy],
      ].forEach(([lx, ly], idx) => {
        lines.push(
          `bpy.ops.mesh.primitive_cube_add(size=1.0, location=(${ox + lx}, ${oy + ly}, ${oz + 0.22 * sz}))`,
          `_part = bpy.context.active_object`,
          `_part.name = ${pyStr(`${baseName}_Leg_${idx + 1}`)}`,
          `_part.scale = (${0.05 * sx}, ${0.05 * sy}, ${0.44 * sz})`,
          ...matLines,
        );
      });
      continue;
    }
    const opMap = {
      cube: "bpy.ops.mesh.primitive_cube_add",
      sphere: "bpy.ops.mesh.primitive_uv_sphere_add",
      cylinder: "bpy.ops.mesh.primitive_cylinder_add",
      cone: "bpy.ops.mesh.primitive_cone_add",
      plane: "bpy.ops.mesh.primitive_plane_add",
      monkey: "bpy.ops.mesh.primitive_monkey_add",
    };
    const op = opMap[kind] || opMap.cube;
    lines.push(
      `${op}(location=(${loc.join(",")}))`,
      `_o = bpy.context.active_object`,
      obj.name ? `_o.name = ${pyStr(obj.name)}` : "",
      `_o.scale = (${scale.join(",")})`,
    );
    if (obj.uvUnwrap !== false) {
      lines.push(...buildSmartUvLines("_o"));
    }
    if (obj.color || obj.materialPreset) {
      lines.push(
        ...buildProceduralMaterialLines("_o", (obj.name || kind) + "_Mat", {
          preset: obj.materialPreset || "noise",
          color: obj.color || [0.6, 0.6, 0.6, 1.0],
          roughness: obj.roughness,
          metallic: obj.metallic,
        }),
      );
    }
  }

  if (character) {
    const cname = pyStr(character.name || "Character");
    const ccolor = character.clothingColor || [0.15, 0.25, 0.65, 1.0];
    const heightScale = Number(character.heightScale || 1.0);
    lines.push(
      ...buildHumanoidRigLines(
        cname,
        heightScale,
        ccolor,
        character.materialPreset || "fabric",
      ),
    );
  }

  if (lighting) {
    lines.push(
      `bpy.ops.object.light_add(type='SUN', location=(4, -4, 6))`,
      `bpy.context.active_object.data.energy = 3.0`,
    );
  }

  if (camera) {
    lines.push(
      `bpy.ops.object.camera_add(location=(4.5, -4.5, 3.0), rotation=(1.1, 0, 0.785))`,
      `bpy.context.scene.camera = bpy.context.active_object`,
    );
  }

  if (animation) {
    const start = Number(animation.frameStart || 1);
    const end = Number(animation.frameEnd || 24);
    const targetName = pyStr(
      animation.target ||
        (character ? `${character.name || "Character"}_Rig` : ""),
    );
    lines.push(
      `bpy.context.scene.frame_start = ${start}`,
      `bpy.context.scene.frame_end = ${end}`,
      `_anim_obj = bpy.data.objects.get(${targetName}) or (bpy.data.objects[0] if bpy.data.objects else None)`,
    );
    if (animation.preset && character) {
      lines.push(
        ...buildPresetAnimationLines(targetName, animation.preset, start, end),
      );
    } else {
      lines.push(
        `if _anim_obj:`,
        `    _anim_obj.keyframe_insert(data_path="location", frame=${start})`,
        `    _anim_obj.location.y += 2.0`,
        `    _anim_obj.keyframe_insert(data_path="location", frame=${end})`,
      );
    }
  }

  if (savePath) {
    lines.push(`bpy.ops.wm.save_as_mainfile(filepath=${pyStr(savePath)})`);
  }

  if (renderPath) {
    lines.push(
      `bpy.context.scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys() else 'CYCLES'`,
      `bpy.context.scene.render.resolution_x = 640`,
      `bpy.context.scene.render.resolution_y = 360`,
      `bpy.context.scene.render.filepath = ${pyStr(renderPath)}`,
      `bpy.ops.render.render(write_still=True)`,
    );
  }

  lines.push(buildInspectScript());
  return lines.filter(Boolean).join("\n");
}

function buildAnimationRenderScript({
  outputPath,
  frameStart = 1,
  frameEnd = 12,
  fps = 24,
  previewFramePath = null,
} = {}) {
  const lines = [
    "import bpy, json, os",
    "scene = bpy.context.scene",
    `scene.frame_start = ${Number(frameStart)}`,
    `scene.frame_end = ${Number(frameEnd)}`,
    `scene.render.fps = ${Number(fps)}`,
    `scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys() else 'CYCLES'`,
    `scene.render.resolution_x = 480`,
    `scene.render.resolution_y = 270`,
    `_formats = scene.render.image_settings.bl_rna.properties['file_format'].enum_items.keys()`,
    `if hasattr(scene.render.image_settings, 'media_type') and 'VIDEO' in scene.render.image_settings.bl_rna.properties['media_type'].enum_items.keys():`,
    `    scene.render.image_settings.media_type = 'VIDEO'`,
    `    scene.render.ffmpeg.format = 'MPEG4'`,
    `    scene.render.ffmpeg.codec = 'H264'`,
    `    scene.render.filepath = ${pyStr(outputPath)}`,
    `elif 'FFMPEG' in _formats:`,
    `    scene.render.image_settings.file_format = 'FFMPEG'`,
    `    scene.render.ffmpeg.format = 'MPEG4'`,
    `    scene.render.ffmpeg.codec = 'H264'`,
    `    scene.render.filepath = ${pyStr(outputPath)}`,
    `else:`,
    `    scene.render.image_settings.file_format = 'PNG'`,
    `    scene.render.filepath = ${pyStr(outputPath)} + "_frame_"`,
    `bpy.ops.render.render(animation=True)`,
  ];
  if (previewFramePath) {
    lines.push(
      `scene.frame_set(${Math.round((Number(frameStart) + Number(frameEnd)) / 2)})`,
      `if hasattr(scene.render.image_settings, 'media_type'): scene.render.image_settings.media_type = 'IMAGE'`,
      `scene.render.image_settings.file_format = 'PNG'`,
      `scene.render.filepath = ${pyStr(previewFramePath)}`,
      `bpy.ops.render.render(write_still=True)`,
    );
  }
  lines.push(
    `print("MIDSKY_RESULT:" + json.dumps({"renderedAnimation": ${pyStr(outputPath)}, "previewFrame": ${previewFramePath ? pyStr(previewFramePath) : "None"}, "frames": ${Number(frameEnd) - Number(frameStart) + 1}}))`,
  );
  return lines.join("\n");
}

function buildEditScript({
  targetName = null,
  scaleFactor = null,
  clothingColor = null,
  slowerFactor = null,
  addSunLight = false,
  animationPreset = null,
  fixLegAnimation = false,
  frameStart = 1,
  frameEnd = 12,
  savePath = null,
} = {}) {
  const lines = ["import bpy, json"];
  if (targetName && scaleFactor) {
    lines.push(
      `for o in bpy.data.objects:`,
      `    if ${pyStr(targetName)}.lower() in o.name.lower():`,
      `        o.scale.z *= ${Number(scaleFactor)}`,
    );
  }
  if (clothingColor) {
    lines.push(
      `for m in bpy.data.materials:`,
      `    if m.use_nodes:`,
      `        b = m.node_tree.nodes.get("Principled BSDF")`,
      `        if b: b.inputs["Base Color"].default_value = (${clothingColor[0]}, ${clothingColor[1]}, ${clothingColor[2]}, 1.0)`,
    );
  }
  if (slowerFactor && Number(slowerFactor) > 1) {
    lines.push(
      `bpy.context.scene.frame_end = int(bpy.context.scene.frame_end * ${Number(slowerFactor)})`,
    );
  }
  if (addSunLight) {
    lines.push(
      `bpy.ops.object.light_add(type='SUN', location=(5, -5, 7))`,
      `bpy.context.active_object.data.energy = 3.5`,
    );
  }
  if (animationPreset || fixLegAnimation) {
    const start = Number(frameStart || 1);
    const end = Number(frameEnd || 12);
    const mid = Math.round((start + end) / 2);
    const stride = fixLegAnimation ? 0.22 : 0.25;
    lines.push(
      `bpy.context.scene.frame_start = ${start}`,
      `bpy.context.scene.frame_end = ${end}`,
      `_anim_obj = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)`,
      `if _anim_obj:`,
      `    bpy.context.view_layer.objects.active = _anim_obj`,
      `    bpy.ops.object.mode_set(mode='POSE')`,
      `    _ik_l = _anim_obj.pose.bones.get("ik_foot_L")`,
      `    _ik_r = _anim_obj.pose.bones.get("ik_foot_R")`,
      `    if _ik_l and _ik_r:`,
      `        if _anim_obj.animation_data and _anim_obj.animation_data.action:`,
      `            _anim_obj.animation_data.action = None`,
      `        for _f, _yl, _yr, _zl, _zr in [(${start}, 0.0, 0.0, 0.0, 0.0), (${mid}, -${stride}, ${stride}, 0.08, 0.0), (${end}, ${stride}, -${stride}, 0.0, 0.08)]:`,
      `            _ik_l.location = (0.0, _yl, _zl)`,
      `            _ik_r.location = (0.0, _yr, _zr)`,
      `            _ik_l.keyframe_insert(data_path="location", frame=_f)`,
      `            _ik_r.keyframe_insert(data_path="location", frame=_f)`,
      `    bpy.ops.object.mode_set(mode='OBJECT')`,
    );
  }
  if (savePath) {
    lines.push(`bpy.ops.wm.save_as_mainfile(filepath=${pyStr(savePath)})`);
  }
  lines.push(buildInspectScript());
  return lines.join("\n");
}

function buildExportScript({ outputPath, format = "obj" } = {}) {
  const fmt = String(format || "obj").toLowerCase();
  const out = pyStr(outputPath);
  const lines = ["import bpy, json"];
  if (fmt === "obj") {
    lines.push(`bpy.ops.wm.obj_export(filepath=${out})`);
  } else if (fmt === "glb" || fmt === "gltf") {
    lines.push(`bpy.ops.export_scene.gltf(filepath=${out})`);
  } else if (fmt === "fbx") {
    lines.push(`bpy.ops.export_scene.fbx(filepath=${out})`);
  } else if (fmt === "stl") {
    lines.push(`bpy.ops.wm.stl_export(filepath=${out})`);
  } else {
    throw Error(`Unsupported 3D export format: ${fmt}`);
  }
  lines.push(
    `print("MIDSKY_RESULT:" + json.dumps({"exported": ${out}, "format": ${pyStr(fmt)}}))`,
  );
  return lines.join("\n");
}

module.exports = {
  isBlenderIntent,
  buildInspectScript,
  buildSceneScript,
  buildAnimationRenderScript,
  buildEditScript,
  buildExportScript,
};
