using KurinijiWar.Core;
using UnityEngine;

namespace KurinijiWar.Gameplay
{
    /// <summary>
    /// Tactical sci-fi 3D arena used in VirtualArena mode and as fallback in Unity Editor.
    /// Hidden automatically during live ARCamera passthrough mode.
    /// </summary>
    public class ArenaEnvironment : MonoBehaviour
    {
        public static ArenaEnvironment Instance { get; private set; }
        public GameObject ArenaRoot { get; private set; }

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            BuildArena();
        }

        private void BuildArena()
        {
            ArenaRoot = new GameObject("TacticalArena");
            Material mFloor = ProceduralModels.MakeMaterial(GameConfig.Hex("#0B1426"), 0.5f, 0.35f);
            Material mGrid = ProceduralModels.MakeMaterial(GameConfig.Hex("#0F3152"), 0.2f, 0.8f, GameConfig.CyanDim, 0.9f);
            Material mCover = ProceduralModels.MakeMaterial(GameConfig.Hex("#162540"), 0.55f, 0.55f);
            Material mCyan = ProceduralModels.MakeMaterial(GameConfig.Cyan, 0.1f, 0.9f, GameConfig.Cyan, 2.2f);
            Material mOrange = ProceduralModels.MakeMaterial(GameConfig.Orange, 0.1f, 0.9f, GameConfig.Orange, 2.2f);

            // Floor slab
            GameObject floor = GameObject.CreatePrimitive(PrimitiveType.Cube);
            floor.name = "ArenaFloor";
            floor.transform.SetParent(ArenaRoot.transform, false);
            floor.transform.position = new Vector3(0, -0.25f, 0);
            floor.transform.localScale = new Vector3(56f, 0.5f, 56f);
            floor.GetComponent<Renderer>().sharedMaterial = mFloor;

            // Glowing grid lines
            for (int i = -24; i <= 24; i += 6)
            {
                CreateLineStrip(ArenaRoot.transform, new Vector3(i, 0.01f, 0), new Vector3(0.08f, 0.02f, 52f), mGrid);
                CreateLineStrip(ArenaRoot.transform, new Vector3(0, 0.01f, i), new Vector3(52f, 0.02f, 0.08f), mGrid);
            }

            // Perimeter walls + glowing top rail
            float half = 26.5f;
            Vector3[] wallPos = { new Vector3(0, 1.3f, half), new Vector3(0, 1.3f, -half), new Vector3(half, 1.3f, 0), new Vector3(-half, 1.3f, 0) };
            Vector3[] wallScale = { new Vector3(54f, 2.6f, 0.8f), new Vector3(54f, 2.6f, 0.8f), new Vector3(0.8f, 2.6f, 54f), new Vector3(0.8f, 2.6f, 54f) };
            for (int i = 0; i < 4; i++)
            {
                GameObject w = GameObject.CreatePrimitive(PrimitiveType.Cube);
                w.transform.SetParent(ArenaRoot.transform, false);
                w.transform.position = wallPos[i];
                w.transform.localScale = wallScale[i];
                w.GetComponent<Renderer>().sharedMaterial = mCover;

                Vector3 railPos = wallPos[i] + Vector3.up * 1.36f;
                Vector3 railScale = new Vector3(wallScale[i].x, 0.14f, wallScale[i].z);
                CreateLineStrip(ArenaRoot.transform, railPos, railScale, i % 2 == 0 ? mCyan : mOrange);
            }

            // Tactical cover barriers around the arena
            Vector3[] covers =
            {
                new Vector3(-8, 0.75f, 9), new Vector3(8, 0.75f, 9),
                new Vector3(-8, 0.75f, -9), new Vector3(8, 0.75f, -9),
                new Vector3(-14, 1.0f, 0), new Vector3(14, 1.0f, 0),
                new Vector3(0, 0.65f, 15), new Vector3(0, 0.65f, -15)
            };
            for (int i = 0; i < covers.Length; i++)
            {
                Vector3 sz = i < 4 ? new Vector3(4.2f, 1.5f, 0.9f) :
                             i < 6 ? new Vector3(1.1f, 2.0f, 5.2f) : new Vector3(5.6f, 1.3f, 1.0f);
                GameObject c = GameObject.CreatePrimitive(PrimitiveType.Cube);
                c.name = "Cover_" + i;
                c.transform.SetParent(ArenaRoot.transform, false);
                c.transform.position = covers[i];
                c.transform.localScale = sz;
                c.GetComponent<Renderer>().sharedMaterial = mCover;

                CreateLineStrip(ArenaRoot.transform, covers[i] + Vector3.up * (sz.y * 0.5f + 0.04f),
                    new Vector3(sz.x + 0.04f, 0.08f, sz.z + 0.04f), i % 2 == 0 ? mCyan : mOrange);
            }

            // Center holographic beacon ring
            CreateLineStrip(ArenaRoot.transform, new Vector3(0, 0.03f, 0), new Vector3(3.4f, 0.04f, 0.14f), mCyan);
            CreateLineStrip(ArenaRoot.transform, new Vector3(0, 0.03f, 0), new Vector3(0.14f, 0.04f, 3.4f), mCyan);
        }

        private static void CreateLineStrip(Transform parent, Vector3 pos, Vector3 scale, Material mat)
        {
            GameObject go = GameObject.CreatePrimitive(PrimitiveType.Cube);
            Destroy(go.GetComponent<Collider>());
            go.transform.SetParent(parent, false);
            go.transform.position = pos;
            go.transform.localScale = scale;
            go.GetComponent<Renderer>().sharedMaterial = mat;
        }

        public void SetVisible(bool visible)
        {
            if (ArenaRoot != null) ArenaRoot.SetActive(visible);
        }
    }
}
