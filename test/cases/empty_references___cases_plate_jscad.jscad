function box_extrude_1_outline_fn(){
    return new CSG.Path2D([[-9,-9],[9,-9]]).appendPoint([9,9]).appendPoint([-9,9]).appendPoint([-9,-9]).close().innerToCAG()
.extrude({ offset: [0, 0, 1] });
}




                function plate_case_fn() {
                    

                // creating part 1 of case plate
                let plate__part_1 = box_extrude_1_outline_fn();

                // make sure that rotations are relative
                let plate__part_1_bounds = plate__part_1.getBounds();
                let plate__part_1_x = plate__part_1_bounds[0].x + (plate__part_1_bounds[1].x - plate__part_1_bounds[0].x) / 2
                let plate__part_1_y = plate__part_1_bounds[0].y + (plate__part_1_bounds[1].y - plate__part_1_bounds[0].y) / 2
                plate__part_1 = translate([-plate__part_1_x, -plate__part_1_y, 0], plate__part_1);
                plate__part_1 = rotate([0,0,0], plate__part_1);
                plate__part_1 = translate([plate__part_1_x, plate__part_1_y, 0], plate__part_1);

                plate__part_1 = translate([0,0,0], plate__part_1);
                let result = plate__part_1;
                
            
                    return result;
                }
            
            
        
            function main() {
                return plate_case_fn();
            }

        