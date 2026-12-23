import { Review } from "./Review";
import { Box, Typography, Button } from "@mui/material";
import { ImportDataInterface } from "../helpers/ImportHelper";
import { ImportPreview } from "../components";
import { Loading } from "./ui";
import { DataSourceType } from "../types";
import { Locale } from "../helpers/Locale";

interface Props {
  setImportData: (data: ImportDataInterface) => void;
  dataImportSource?: string;
  importData: ImportDataInterface;
  isLoadingSourceData: boolean;
  setActiveTab: (tabName: string) => void
}

export const TabPreview = (props: Props) => {
  const getPreview = () => {
    if (props.importData) return <ImportPreview triggerRender={1} importData={props.importData} />;
  };

  return (
    <Box>
      <Typography variant="h2" sx={{ mb: 0.5 }}>
        {Locale.label("preview.title", "Preview Your Data")}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        {Locale.label("preview.subtitle", "Review what was found before choosing a destination.")}
      </Typography>

      {props.importData && <Review data={props.importData} source={props.dataImportSource} change={props.setImportData} />}
      {props.isLoadingSourceData && props.dataImportSource === DataSourceType.B1_DB && (
        <Loading message={Locale.label("preview.loading", "Loading data from B1 database...")} />
      )}

      {props.importData && (
        <Box
          sx={{
            maxHeight: "60vh",
            overflowY: "auto",
            mb: 3,
            border: 1,
            borderColor: "divider",
            borderRadius: 1
          }}
        >
          {getPreview()}
        </Box>
      )}

      {props.importData && (
        <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
          <Button
            onClick={() => props.setActiveTab("step3")}
            variant="contained"
            color="primary"
            size="large"
            sx={{
              textTransform: "none",
              borderRadius: 2,
              fontWeight: 600,
              px: 4
            }}
          >
            {Locale.label("preview.continue", "Continue to Destination")}
          </Button>
        </Box>
      )}
    </Box>
  );
};
